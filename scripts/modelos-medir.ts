// pnpm modelos:medir [--dias 30] [--amostra 50] [--gravar]
//
// --gravar: grava o código do modelo (offers.modelo) nas ofertas do período, só onde mudou. As novas já nascem com ele
// (worker/pipeline.ts) e a reclassificação refaz os últimos 7 dias; isto cobre as mais antigas. Backup antes.
//
// --amostra N: só a lista de N grupos sem conflito em 2+ lojas, sorteados (sempre os mesmos), em Markdown, para
// conferir no olho se cada grupo é mesmo um produto só.
//
// Fase 3, nível 2 (02/12): mede, sem gravar nada, se o código do modelo (src/lib/modelo.ts) junta certo o mesmo produto.
// - Cobertura: quantas ofertas têm código.
// - Gabarito: as ofertas do mesmo anúncio da loja (nível 1) têm de dar o mesmo código.
// - Grupos: códigos em mais de uma loja; conflitos (marcas diferentes, números que não batem, preço espalhado demais).
// - Ganho: ofertas da última semana sem histórico próprio que ganhariam o preço conferido de outra loja.
// - Amostra para conferir no olho.
import "dotenv/config";
import { prisma } from "../src/lib/db/prisma";
import { codigoDoModelo, especificacoes, especificacoesBatem, type Especificacoes } from "../src/lib/modelo";
import { DIA, atras } from "../src/lib/tempo";

const pct = (a: number, b: number) => `${a} (${b ? Math.round((100 * a) / b) : 0}%)`;
const reais = (c: number) => `R$ ${(c / 100).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;

async function main() {
  const a = process.argv.slice(2);
  const i = a.indexOf("--dias");
  const dias = Math.max(1, Math.min(120, Number(i >= 0 ? a[i + 1] : 30) || 30));
  const ofertas = await prisma.offer.findMany({
    where: { kind: "produto", createdAt: { gte: atras(dias * DIA) } },
    select: { id: true, title: true, store: true, productId: true, priceCardCents: true, verifyStatus: true, createdAt: true, modelo: true },
  });

  if (a.includes("--gravar")) {
    const mudou = ofertas.flatMap((o) => {
      const codigo = codigoDoModelo(o.title)?.codigo ?? null;
      return codigo === o.modelo ? [] : [{ id: o.id, modelo: codigo }];
    });
    for (let k = 0; k < mudou.length; k += 1000) {
      await prisma.$executeRaw`
        update offers o set modelo = v.modelo
        from jsonb_to_recordset(${JSON.stringify(mudou.slice(k, k + 1000))}::jsonb) as v(id int, modelo text)
        where o.id = v.id`;
    }
    console.log(`Código do modelo gravado em ${mudou.length} de ${ofertas.length} ofertas (${dias} dias).`);
    return;
  }
  const pontos = new Map(
    (await prisma.$queryRaw<{ product_id: number; n: number }[]>`select product_id, count(*)::int as n from price_points group by 1`).map((r) => [r.product_id, r.n]),
  );

  type Item = (typeof ofertas)[number] & { codigo: string; marca: string | null; esp: Especificacoes };
  const comCodigo: Item[] = [];
  for (const o of ofertas) {
    const m = codigoDoModelo(o.title);
    if (m) comCodigo.push({ ...o, ...m, esp: especificacoes(o.title) });
  }

  // Gabarito: o mesmo anúncio (nível 1) tem de dar o mesmo código.
  const porAnuncio = new Map<number, Set<string>>();
  for (const o of comCodigo) if (o.productId) porAnuncio.set(o.productId, (porAnuncio.get(o.productId) ?? new Set()).add(o.codigo));
  const anunciosComDois = [...porAnuncio.values()].filter((s) => s.size >= 1);
  const instaveis = [...porAnuncio.entries()].filter(([, s]) => s.size > 1);

  // Grupos por código.
  const grupos = new Map<string, Item[]>();
  for (const o of comCodigo) grupos.set(o.codigo, [...(grupos.get(o.codigo) ?? []), o]);
  type Info = { codigo: string; itens: Item[]; lojas: Set<string>; marcas: Set<string>; numerosBatem: boolean; espalhado: boolean; precos: number[] };
  const infos: Info[] = [...grupos.entries()].map(([codigo, itens]) => {
    const precos = itens.filter((x) => x.verifyStatus === "verificado" && x.priceCardCents).map((x) => x.priceCardCents!);
    const lo = Math.min(...precos);
    const hi = Math.max(...precos);
    return {
      codigo,
      itens,
      lojas: new Set(itens.map((x) => x.store ?? "?")),
      marcas: new Set(itens.map((x) => x.marca).filter((m): m is string => !!m)),
      numerosBatem: itens.every((x) => especificacoesBatem(itens[0].esp, x.esp)),
      espalhado: precos.length >= 2 && hi / lo > 2,
      precos,
    };
  });
  const entreLojas = infos.filter((g) => g.lojas.size >= 2 && ![...g.lojas].every((s) => s === "?"));
  const conflitoMarca = infos.filter((g) => g.marcas.size > 1);
  const conflitoNumeros = infos.filter((g) => !g.numerosBatem);
  const espalhados = infos.filter((g) => g.espalhado);
  const limpos = (g: Info) => g.marcas.size <= 1 && g.numerosBatem && !g.espalhado;

  // Ganho: ofertas da última semana sem histórico próprio que achariam preço conferido de outro anúncio do mesmo código.
  const semana = atras(7 * DIA);
  const temHist = (o: Item) => !!o.productId && (pontos.get(o.productId) ?? 0) > 0;
  let ganham = 0;
  for (const g of infos.filter(limpos)) {
    const comHist = new Set(g.itens.filter(temHist).map((x) => x.productId));
    if (!comHist.size) continue;
    ganham += g.itens.filter((x) => x.createdAt >= semana && !temHist(x)).length;
  }

  const j = a.indexOf("--amostra");
  if (j >= 0) {
    const n = Math.max(1, Math.min(200, Number(a[j + 1]) || 50));
    // Sorteio fixo: a ordem vem de um hash do código, então a mesma lista sai de novo amanhã.
    const hash = (s: string) => [...s].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7);
    const escolhidos = entreLojas.filter(limpos).sort((x, y) => hash(x.codigo) - hash(y.codigo)).slice(0, n);
    console.log(`# Amostra do nível 2: ${escolhidos.length} grupos em 2+ lojas (${dias} dias)\n`);
    console.log("Cada grupo junta ofertas pelo código do modelo. Marque os que juntam produtos diferentes.\n");
    for (const g of escolhidos) {
      const faixa = g.precos.length ? `${reais(Math.min(...g.precos))} a ${reais(Math.max(...g.precos))} conferido` : "sem preço conferido";
      console.log(`- [ ] **${g.codigo}** (${[...g.lojas].join(", ")}; ${g.itens.length} ofertas; ${faixa})`);
      for (const x of [...new Map(g.itens.map((y) => [y.store, y])).values()].slice(0, 3)) console.log(`    - ${x.store ?? "?"}: ${x.title.replace(/\s+/g, " ").slice(0, 90)}`);
    }
    return;
  }

  console.log(`Ofertas de produto nos últimos ${dias} dias: ${ofertas.length}`);
  console.log(`Com código do modelo: ${pct(comCodigo.length, ofertas.length)}, em ${grupos.size} códigos`);
  console.log(`Gabarito (mesmo anúncio da loja): ${pct(instaveis.length, anunciosComDois.length)} anúncios deram mais de um código`);
  console.log(`Códigos em 2+ lojas: ${entreLojas.length} (${entreLojas.reduce((n, g) => n + g.itens.length, 0)} ofertas)`);
  console.log(`Conflitos: marcas diferentes ${conflitoMarca.length} · números que não batem ${conflitoNumeros.length} · preço conferido espalhado (mais que o dobro) ${espalhados.length}`);
  console.log(`Ganham preço conferido de outro anúncio (última semana, sem histórico próprio): ${ganham} ofertas`);

  const titulo = (s: string) => s.replace(/\s+/g, " ").slice(0, 72);
  const mostrar = (g: Info) => {
    const faixa = g.precos.length ? `${reais(Math.min(...g.precos))}–${reais(Math.max(...g.precos))}` : "sem preço conferido";
    const exemplos = [...new Map(g.itens.map((x) => [x.store, x])).values()].slice(0, 3);
    console.log(`\n  ${g.codigo} · ${[...g.lojas].join(", ")} · ${g.itens.length} ofertas · ${faixa}${g.marcas.size ? ` · ${[...g.marcas].join("/")}` : ""}`);
    for (const x of exemplos) console.log(`    [${x.store ?? "?"}] ${titulo(x.title)}`);
  };
  console.log("\nAmostra de códigos em 2+ lojas (sem conflito):");
  entreLojas.filter(limpos).sort((x, y) => y.lojas.size - x.lojas.size || y.itens.length - x.itens.length).slice(0, 12).forEach(mostrar);
  console.log("\nConflitos (para conferir):");
  [...conflitoMarca, ...conflitoNumeros, ...espalhados].slice(0, 8).forEach(mostrar);
  if (instaveis.length) {
    console.log("\nMesmo anúncio com códigos diferentes (até 5):");
    for (const [pid, s] of instaveis.slice(0, 5)) {
      const ex = comCodigo.filter((x) => x.productId === pid).slice(0, 2);
      console.log(`  produto ${pid}: ${[...s].join(" × ")}`);
      for (const x of ex) console.log(`    ${titulo(x.title)}`);
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error((e as Error).message);
    process.exit(1);
  });
