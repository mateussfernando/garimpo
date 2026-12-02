// A referência do mesmo modelo em outras lojas, lida do banco para várias ofertas de uma vez (Fase 3, nível 2, 02/12).
// Duas consultas: as ofertas com os mesmos códigos e os preços conferidos dos anúncios delas, nos últimos 30 dias. As
// travas ficam na função pura referenciaDoModelo (src/lib/modelo.ts). Usada pela IA (worker/ai/analises.ts) e pelo
// Detalhe (src/lib/detail.ts). Os nomes das lojas já saem prontos (KaBuM!, Amazon...).
import { STORES } from "@/config/stores";
import { prisma } from "@/lib/db/prisma";
import { referenciaDoModelo, type OfertaDoModelo, type PontoDoModelo, type ReferenciaModelo } from "@/lib/modelo";
import { DIA } from "@/lib/tempo";

export type OfertaParaModelo = {
  id: number;
  modelo: string | null;
  title: string;
  productId: number | null;
  priceCardCents: number | null;
  priceBasis: string | null;
};

const nomeDaLoja = (slug: string | null) => (slug ? (STORES.find((s) => s.slug === slug)?.name ?? slug) : "loja desconhecida");

const guardadas = new Map<number, { at: number; ref: ReferenciaModelo | null }>();
const VALE_MS = 60_000;

/**
 * O mesmo, guardado por 60 s por oferta: a Vitrine pede a lista várias vezes por minuto (o filtro "Com histórico" e o
 * aviso do card usam isto). Só as ofertas que ainda não estão guardadas vão ao banco.
 */
export async function referenciasDoModeloGuardadas(ofertas: OfertaParaModelo[]): Promise<Map<number, ReferenciaModelo>> {
  const agora = Date.now();
  const faltam = ofertas.filter((o) => o.modelo && (guardadas.get(o.id)?.at ?? 0) <= agora - VALE_MS);
  if (faltam.length) {
    const novas = await referenciasDoModelo(faltam);
    for (const o of faltam) guardadas.set(o.id, { at: agora, ref: novas.get(o.id) ?? null });
    if (guardadas.size > 20_000) for (const [id, v] of guardadas) if (v.at <= agora - VALE_MS) guardadas.delete(id);
  }
  const out = new Map<number, ReferenciaModelo>();
  for (const o of ofertas) {
    const r = o.modelo ? guardadas.get(o.id)?.ref : null;
    if (r) out.set(o.id, r);
  }
  return out;
}

/** A referência de cada oferta (só as que passam nas travas), pelo id da oferta. */
export async function referenciasDoModelo(ofertas: OfertaParaModelo[], agora = new Date()): Promise<Map<number, ReferenciaModelo>> {
  const out = new Map<number, ReferenciaModelo>();
  const codigos = [...new Set(ofertas.map((o) => o.modelo).filter((m): m is string => !!m))];
  if (!codigos.length) return out;
  const desde = new Date(agora.getTime() - 30 * DIA);

  const grupo = await prisma.offer.findMany({
    where: { modelo: { in: codigos }, kind: "produto", createdAt: { gte: desde } },
    select: { modelo: true, title: true, store: true, productId: true },
  });
  const porCodigo = new Map<string, OfertaDoModelo[]>();
  for (const g of grupo) {
    const lista = porCodigo.get(g.modelo!) ?? [];
    lista.push({ productId: g.productId, loja: nomeDaLoja(g.store), titulo: g.title });
    porCodigo.set(g.modelo!, lista);
  }

  const pids = [...new Set(grupo.map((g) => g.productId).filter((x): x is number => x != null))];
  const pts = pids.length
    ? await prisma.pricePoint.findMany({
        where: { productId: { in: pids }, observedAt: { gte: desde } },
        select: { productId: true, priceCardCents: true, cashCents: true, product: { select: { store: true } } },
      })
    : [];
  const porProduto = new Map<number, PontoDoModelo[]>();
  for (const p of pts) {
    const lista = porProduto.get(p.productId) ?? [];
    lista.push({ productId: p.productId, loja: nomeDaLoja(p.product.store), cartaoCents: p.priceCardCents, pixCents: p.cashCents });
    porProduto.set(p.productId, lista);
  }

  for (const o of ofertas) {
    if (!o.modelo) continue;
    const g = porCodigo.get(o.modelo) ?? [];
    const doCodigo = new Set(g.map((x) => x.productId).filter((x): x is number => x != null));
    const pontos = [...doCodigo].flatMap((pid) => porProduto.get(pid) ?? []);
    const r = referenciaDoModelo({ codigo: o.modelo, titulo: o.title, productId: o.productId, precoCents: o.priceCardCents, base: o.priceBasis }, g, pontos);
    if (r) out.set(o.id, r);
  }
  return out;
}
