import { STORES } from "@/config/stores";
import { estatisticas, pontoD, type PontoPreco } from "@/lib/historico";
import { mercadoDe, notaRapida, type Partes } from "@/lib/nota-algoritmo";

/** O que a nota de uma oferta precisa dela (as colunas de `offers`). */
export type OfertaNota = {
  id: number;
  store: string | null;
  priceCardCents: number | null;
  listPriceCents: number | null;
  refMinCents: number | null;
  refMaxCents: number | null;
  freeShipping: boolean | null;
  shippingCents: number | null;
  alvoId: number | null;
  bandKey: string | null;
  verifyStatus: string;
  available: boolean | null;
};

/** Uma linha de `oferta_alvo` com Alvo: a oferta num Alvo de uma conta. */
export type LinhaDono = { userId: number; alvoId: number | null; bandKey: string | null; hitAt: Date | null };

/** A referência de uma faixa (`alvo_refs`). */
export type RefFaixa = { medianCents: number | null; n: number; targetCents: number | null; ceilingCents: number | null; label: string };

export type NotasDaOferta = {
  /** A nota geral (de quem não tem a oferta num Alvo); null quando só as das contas foram pedidas. */
  geral: { nota: number | null; parts: Partes } | null;
  donos: {
    userId: number;
    nota: number | null;
    parts: Partes;
    /** Bateu o preço-alvo agora pela primeira vez (preço conferido na loja e ainda à venda). */
    firstHit: boolean;
    ref: RefFaixa | null;
  }[];
};

/**
 * As notas de uma oferta, sem banco: a geral compara o preço com o mercado da faixa do sistema (sem o preço-alvo de
 * ninguém); a de cada conta usa o preço-alvo dela. Usada pela nota de uma oferta só e pela de muitas em lote.
 */
export function notasDaOferta(
  o: OfertaNota,
  pontos: PontoPreco[],
  refDe: (alvoId: number, bandKey: string) => RefFaixa | null,
  donos: LinhaDono[],
  opts: { geral: boolean; agora: number },
): NotasDaOferta {
  const store = o.store ? STORES.find((s) => s.slug === o.store) : null;
  // Desconto real (D): o preço de agora contra o histórico do produto (price_points); sem série, o mínimo e o máximo do Promobit.
  const D = pontoD(estatisticas(pontos, o.priceCardCents, o.listPriceCents, opts.agora), { minCents: o.refMinCents, maxCents: o.refMaxCents }, o.priceCardCents);
  const base = { priceCardCents: o.priceCardCents, D, storeTrust: store?.trust ?? null, freeShipping: o.freeShipping, shippingCents: o.shippingCents };
  let geral: NotasDaOferta["geral"] = null;
  if (opts.geral) {
    const ref = o.alvoId && o.bandKey ? refDe(o.alvoId, o.bandKey) : null;
    const r = notaRapida({ ...base, ...mercadoDe(ref) });
    geral = { nota: r.nota, parts: r.parts };
  }
  const out: NotasDaOferta["donos"] = [];
  for (const p of donos) {
    if (p.alvoId == null) continue;
    const ref = p.bandKey ? refDe(p.alvoId, p.bandKey) : null;
    const r = notaRapida({ ...base, targetCents: ref?.targetCents ?? null, ceilingCents: ref?.ceilingCents ?? null });
    // Alvo atingido de verdade: preço conferido na loja, dentro de uma faixa com referência, e ainda à venda.
    const hit = r.alvoAtingido && o.verifyStatus === "verificado" && o.available !== false;
    out.push({ userId: p.userId, nota: r.nota, parts: r.parts, firstHit: hit && !p.hitAt, ref });
  }
  return { geral, donos: out };
}
