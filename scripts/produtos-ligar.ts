// pnpm produtos:ligar [--dias 60] [--aplicar]
//
// Fase 3, nível 1 (02/12): liga ao anúncio da loja as ofertas antigas que têm o ID do produto no próprio link, mas
// ficaram sem produto porque a conferência não leu o preço (robots.txt, 403, loja que monta o preço em JavaScript).
// Mesma regra da conferência (anuncioDaLoja em src/config/stores.ts): só loja com leitor de ID, sem encurtador nem
// link de lista. Sem --aplicar, só conta. Com --aplicar, faça antes `pnpm db:backup antes-ligar-produtos`.
import "dotenv/config";
import { anuncioDaLoja, cleanUrl } from "../src/config/stores";
import { prisma } from "../src/lib/db/prisma";
import { DIA, atras } from "../src/lib/tempo";
import { scoreMany } from "../worker/pipeline";

function lerArgs() {
  const a = process.argv.slice(2);
  const i = a.indexOf("--dias");
  const dias = Math.max(1, Math.min(365, Number(i >= 0 ? a[i + 1] : 60) || 60));
  return { dias, aplicar: a.includes("--aplicar") };
}

async function main() {
  const { dias, aplicar } = lerArgs();
  const ofertas = await prisma.offer.findMany({
    where: { productId: null, kind: "produto", url: { not: null }, createdAt: { gte: atras(dias * DIA) } },
    select: { id: true, url: true, title: true, createdAt: true },
  });
  // Um anúncio (loja + ID) para várias ofertas: o produto é criado uma vez.
  const porAnuncio = new Map<string, { store: string; pid: string; url: string; title: string; ofertas: { id: number; recente: boolean }[] }>();
  const recente = atras(7 * DIA);
  for (const o of ofertas) {
    const a = anuncioDaLoja(o.url);
    if (!a) continue;
    const chave = `${a.store.slug}\u0000${a.pid}`;
    const g = porAnuncio.get(chave) ?? { store: a.store.slug, pid: a.pid, url: cleanUrl(o.url!), title: o.title.slice(0, 300), ofertas: [] };
    g.ofertas.push({ id: o.id, recente: o.createdAt >= recente });
    porAnuncio.set(chave, g);
  }
  const grupos = [...porAnuncio.values()];
  const ligaveis = grupos.reduce((n, g) => n + g.ofertas.length, 0);

  // Quantos desses anúncios já existem, e quantos já têm preço conferido (essas ofertas ganham histórico na hora).
  const existentes = grupos.length
    ? await prisma.$queryRaw<{ id: number; store: string; pid: string; pontos: number }[]>`
        select p.id, p.store, p.store_product_id as pid, (select count(*)::int from price_points pp where pp.product_id = p.id) as pontos
        from products p
        join jsonb_to_recordset(${JSON.stringify(grupos.map((g) => ({ store: g.store, pid: g.pid })))}::jsonb) as v(store text, pid text)
          on p.store = v.store and p.store_product_id = v.pid`
    : [];
  const comHistorico = new Set(existentes.filter((e) => e.pontos > 0).map((e) => `${e.store}\u0000${e.pid}`));
  const ganhamHistorico = grupos.filter((g) => comHistorico.has(`${g.store}\u0000${g.pid}`)).reduce((n, g) => n + g.ofertas.length, 0);
  const porLoja = new Map<string, number>();
  for (const g of grupos) porLoja.set(g.store, (porLoja.get(g.store) ?? 0) + g.ofertas.length);

  console.log(`Ofertas sem produto nos últimos ${dias} dias: ${ofertas.length}`);
  console.log(`Com o anúncio no link (ligáveis): ${ligaveis}, em ${grupos.length} anúncios (${existentes.length} já existem como produto)`);
  console.log(`Ganham histórico de preço conferido na hora: ${ganhamHistorico}`);
  console.log(`Por loja: ${[...porLoja].sort((a, b) => b[1] - a[1]).map(([s, n]) => `${s} ${n}`).join(" · ")}`);
  if (!aplicar) {
    console.log("\nSó contei. Para ligar: `pnpm db:backup antes-ligar-produtos` e depois `pnpm produtos:ligar --aplicar`.");
    return;
  }

  // Cria os anúncios que faltam (os que já existem ficam como estão) e liga as ofertas, só as que seguem sem produto.
  await prisma.$executeRaw`
    insert into products (store, store_product_id, canonical_url, title)
    select v.store, v.pid, v.url, v.title
    from jsonb_to_recordset(${JSON.stringify(grupos.map((g) => ({ store: g.store, pid: g.pid, url: g.url, title: g.title })))}::jsonb)
      as v(store text, pid text, url text, title text)
    on conflict (store, store_product_id) do nothing`;
  const ids = await prisma.$queryRaw<{ id: number; store: string; pid: string }[]>`
    select p.id, p.store, p.store_product_id as pid
    from products p
    join jsonb_to_recordset(${JSON.stringify(grupos.map((g) => ({ store: g.store, pid: g.pid })))}::jsonb) as v(store text, pid text)
      on p.store = v.store and p.store_product_id = v.pid`;
  const idDe = new Map(ids.map((r) => [`${r.store}\u0000${r.pid}`, r.id]));
  const pares = grupos.flatMap((g) => g.ofertas.map((o) => ({ id: o.id, product_id: idDe.get(`${g.store}\u0000${g.pid}`)! })));
  const ligadas = await prisma.$executeRaw`
    update offers o set product_id = v.product_id
    from jsonb_to_recordset(${JSON.stringify(pares)}::jsonb) as v(id int, product_id int)
    where o.id = v.id and o.product_id is null`;
  console.log(`\nLigadas: ${ligadas} ofertas.`);

  // A nota das ofertas da última semana pode ganhar o histórico do anúncio (o D).
  const recentes = grupos.flatMap((g) => g.ofertas.filter((o) => o.recente).map((o) => o.id));
  if (recentes.length) {
    await scoreMany(recentes);
    console.log(`Notas refeitas: ${recentes.length} ofertas dos últimos 7 dias.`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error((e as Error).message);
    process.exit(1);
  });
