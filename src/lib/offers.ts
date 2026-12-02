import { STORES } from "@/config/stores";
import { prisma } from "@/lib/db/prisma";
import { NA_VITRINE, asJson, type OfferExtra, type OfferSpecs } from "@/lib/db/types";
import { getAiStatus, type AiStatus } from "@/lib/ai-usage";
import { getJanelaHoras } from "@/lib/janela";
import { estatisticas, type HistoricoDTO } from "@/lib/historico";
import { montarNota, type NotaDetalheDTO } from "@/lib/nota";
import { mercadoDe, notaDePartes, pontoA, type Partes } from "@/lib/nota-algoritmo";
import { reguaDePosicao } from "@/lib/nota-posicao";
import { RENDIMENTO_PADRAO_PCT, compensa, valorDe, type Compensa, type PrecoPref } from "@/lib/preco";
import { referenciasDoModeloGuardadas } from "@/lib/modelo-db";
import { clusterSameProduct } from "@/lib/same-product";
import { COLETA_KEY, getSetting, type ColetaState } from "@/lib/settings";
import { DIA, HORA, atras, inicioDoDia } from "@/lib/tempo";

export type Verdict = "excelente" | "boa" | "ok" | "fraca" | "evitar";
/** Análise da IA da oferta (worker/ai/analises.ts). */
export type OfferAiDTO = {
  verdict: Verdict;
  score: number;
  confidence: "alta" | "media" | "baixa";
  summary: string;
  pros: string[];
  cons: string[];
  at: string;
};

/** O mesmo produto numa loja: a melhor oferta daquela loja dentro do card (para comparar as lojas). */
export type StoreQuoteDTO = {
  id: number;
  /** Nome da loja; null = loja não identificada (link de encurtador que não abriu). */
  store: string | null;
  title: string;
  url: string | null;
  priceCardCents: number | null;
  installments: number | null;
  installmentCents: number | null;
  interest: boolean | null;
  cashCents: number | null;
  freeShipping: boolean | null;
  shippingCents: number | null;
  coupon: string | null;
  verifyStatus: string;
  verifiedAt: string | null;
  available: boolean | null;
  sources: string[];
  createdAt: string;
};

/** Posts do Pelando começam com "Por R$ 26,69:"; o preço já aparece à parte. */
export const cleanTitle = (t: string) => t.replace(/^\s*Por\s+R\$\s*[\d.,]+\s*:\s*/i, "").trim();

export type OfferDTO = {
  id: number;
  title: string;
  store: string | null;
  url: string | null;
  imageUrl: string | null;
  priceCardCents: number | null;
  priceBasis: string | null;
  installments: number | null;
  installmentCents: number | null;
  interest: boolean | null;
  cashCents: number | null;
  listPriceCents: number | null;
  freeShipping: boolean | null;
  shippingCents: number | null;
  coupon: string | null;
  /** Slug da categoria (src/config/categories.ts); null = ainda sem categoria (a IA classifica em lote). */
  category: string | null;
  /** O que a IA acha da oferta; null = ainda não analisada. */
  ia: OfferAiDTO | null;
  /** "regra" ou "ia". */
  categorySource: string | null;
  verifyStatus: string;
  verifyNote: string | null;
  verifiedAt: string | null;
  /** Nota única, de 0,0 a 10,0 (uma casa): a mistura do algoritmo com a IA (src/lib/nota.ts). null = nada opinou ainda. */
  nota: number | null;
  /** Como a nota saiu: de quem, com que peso, se divergem (src/lib/nota.ts). */
  notaDetalhe: NotaDetalheDTO | null;
  /** O preço de agora contra o histórico do produto (preços que o próprio app registrou); null = pouca história. */
  historico: HistoricoDTO | null;
  /** Mínimo e máximo de referência da página do Promobit; null = a oferta não veio de lá. */
  refPromobit: { minCents: number; maxCents: number } | null;
  /** O mesmo modelo tem preço conferido em outras lojas (Fase 3, nível 2): o código e quantas lojas. Os números ficam no Detalhe. */
  mesmoModelo: { codigo: string; lojas: number } | null;
  curtidas: number | null;
  /** Pix ou parcelar, qual compensa (estimativa pelo rendimento do dinheiro); null = falta Pix ou parcelas, ou empate. */
  compensa: Compensa | null;
  /** Os sinais do algoritmo (0 a 1); null = não se sabe, e o sinal ficou fora da conta. */
  notaParts: Partes | null;
  watched: boolean;
  snoozedUntil: string | null;
  /** O Alvo e o preço-alvo da faixa do produto (null = faixa ainda sem referência). */
  alvo: { slug: string; name: string; targetCents: number | null } | null;
  /** Faixa em que o produto é comparado (ex.: Monitor 27" QHD), com a mediana e quantos preços a formam. */
  band: { key: string; label: string; medianCents: number | null; n: number } | null;
  alvoTetoCents: number | null;
  alvoAtingido: boolean;
  specs: OfferSpecs | null;
  /** false = a loja diz que acabou; null = não sabemos. */
  available: boolean | null;
  extra: OfferExtra | null;
  source: string;
  sourceKind: string;
  /** Todas as fontes que postaram este produto, e as ofertas reunidas neste card. */
  sources: string[];
  groupIds: number[];
  /** Uma linha por loja que tem este produto, a mais barata primeiro (esgotada por último). Uma só = nada a comparar. */
  lojas: StoreQuoteDTO[];
  /** Na Vitrine de todos (is_active). false = um admin tirou esta oferta. */
  isActive: boolean;
  /** O produto está na Vitrine; false = um admin tirou o produto inteiro; null = oferta sem produto da loja. */
  productActive: boolean | null;
  /** A postagem mais recente do produto (ordena "mais novos"). */
  createdAt: string;
  /** A primeira vez que a oferta (ou o mesmo produto, no card agrupado) apareceu: a data "Entrou" do card. */
  entrouEm: string;
};

/**
 * A Vitrine de uma conta: as ofertas de produto da janela da Vitrine (48 h por padrão; o admin muda no Painel), menos as que ela descartou, com o Alvo, a nota, o preço-alvo
 * e o "Alvo atingido" dela (oferta_alvo) e as marcações dela (oferta_usuario). Sem Alvo dela na oferta, vale a nota geral.
 */
export async function listOffers(opts: { userId: number | null; onlyId?: number; pref?: PrecoPref }): Promise<OfferDTO[]> {
  const { userId } = opts; // null = visitante: sem Alvo, sem marcações, com a nota geral
  const pref: PrecoPref = opts.pref ?? "cartao"; // o preço em destaque: a nota, o ouro e a comparação entre lojas seguem ele
  const since = atras((await getJanelaHoras()) * HORA);
  const include = {
    analysis: true,
    source: { select: { name: true, kind: true } },
    product: { select: { imageUrl: true, isActive: true } },
  } as const;
  let found;
  if (opts.onlyId != null) {
    found = await prisma.offer.findMany({ where: { id: opts.onlyId }, include });
  } else {
    const descartadas =
      userId == null
        ? []
        : (await prisma.ofertaUsuario.findMany({ where: { userId, dismissed: true, offer: { createdAt: { gte: since } } }, select: { offerId: true } })).map((r) => r.offerId);
    const where = { kind: "produto", createdAt: { gte: since }, ...NA_VITRINE, ...(descartadas.length ? { id: { notIn: descartadas } } : {}) };
    // 3000, como a IA analisa (worker/ai/analises.ts): sem o A do algoritmo muita oferta fica sem nota dele e só a IA a ordena.
    found = await prisma.offer.findMany({ where, include, orderBy: [{ nota: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }], take: 3000 });
    // As ofertas nos Alvos da conta entram sempre, mesmo fora das 3000 de nota geral mais alta.
    const got = new Set(found.map((o) => o.id));
    const nosAlvos =
      userId == null
        ? []
        : (await prisma.ofertaAlvo.findMany({ where: { userId, alvoId: { not: null }, offer: where }, select: { offerId: true } }))
            .map((r) => r.offerId)
            .filter((id) => !got.has(id));
    if (nosAlvos.length) found = [...found, ...(await prisma.offer.findMany({ where: { id: { in: nosAlvos } }, include }))];
  }
  const ids = found.map((o) => o.id);
  const [pessoais, marcas] = ids.length && userId != null
    ? await Promise.all([
        prisma.ofertaAlvo.findMany({
          where: { userId, offerId: { in: ids }, alvoId: { not: null } },
          include: { alvo: { select: { slug: true, name: true, isActive: true, deletedAt: true } } },
        }),
        prisma.ofertaUsuario.findMany({ where: { userId, offerId: { in: ids } } }),
      ])
    : [[], []];
  // Histórico de 30 dias dos produtos: preços que o próprio app registrou ao conferir as lojas (price_points).
  const produtoIds = [...new Set(found.map((o) => o.productId).filter((x): x is number => x != null))];
  const pontos = produtoIds.length
    ? await prisma.pricePoint.findMany({ where: { productId: { in: produtoIds }, observedAt: { gte: atras(30 * DIA) } }, select: { productId: true, observedAt: true, priceCardCents: true, cashCents: true } })
    : [];
  const serieDe = new Map<number, { t: number; card: number | null; cash: number | null }[]>();
  for (const x of pontos) serieDe.set(x.productId, [...(serieDe.get(x.productId) ?? []), { t: x.observedAt.getTime(), card: x.priceCardCents, cash: x.cashCents }]);
  // O mesmo modelo em outras lojas (nível 2, com as travas), guardado por 60 s: só para o filtro e o card.
  const modelos = await referenciasDoModeloGuardadas(found);
  const agora = Date.now();
  const cfg = (await getSetting<number>("rendimento_mensal"))?.value;
  const rendimento = typeof cfg === "number" && cfg >= 0 && cfg < 10 ? cfg : RENDIMENTO_PADRAO_PCT;
  const meuAlvo = new Map(pessoais.filter((p) => p.alvo?.isActive && !p.alvo.deletedAt).map((p) => [p.offerId, p]));
  const marcaDe = new Map(marcas.map((m) => [m.offerId, m]));
  // A referência da faixa (alvo + faixa) não é uma relação do Prisma: vem numa consulta só e é ligada aqui.
  // Com o Pix em destaque, o A da nota geral também é refeito: precisa do mercado da faixa do sistema.
  const alvoIds = [
    ...new Set([...meuAlvo.values()].map((p) => p.alvoId!).concat(pref === "pix" ? found.map((o) => o.alvoId).filter((x): x is number => x != null) : [])),
  ];
  const refRows = alvoIds.length ? await prisma.alvoRef.findMany({ where: { alvoId: { in: alvoIds } } }) : [];
  const refBy = new Map(refRows.map((r) => [`${r.alvoId}:${r.bandKey}`, r]));
  const rows = found.map((o) => {
    const p = meuAlvo.get(o.id);
    return {
      o,
      p,
      alvo: p?.alvo ?? null,
      ref: p?.bandKey ? refBy.get(`${p.alvoId}:${p.bandKey}`) : undefined,
      refGeral: o.alvoId != null && o.bandKey ? refBy.get(`${o.alvoId}:${o.bandKey}`) : undefined,
      marca: marcaDe.get(o.id),
      source: o.source.name,
      sourceKind: o.source.kind,
      productImage: o.product?.imageUrl ?? null,
      ia: o.analysis,
    };
  });
  const all = rows.map(({ o, p, alvo, ref, refGeral, marca, source, sourceKind, productImage, ia }) => {
    const algo = algoritmoDoModo(o, p, ref, refGeral, pref);
    const precoDoModo = valorDe(o, pref);
    // Série no preço em destaque: no Pix, o Pix de cada dia (cai no cartão onde não houve Pix).
    const serie = (o.productId ? (serieDe.get(o.productId) ?? []) : []).flatMap((x) => {
      const v = pref === "pix" && x.cash != null && x.cash > 0 ? x.cash : x.card;
      return v != null ? [{ t: x.t, cents: v }] : [];
    });
    return {
    productId: o.productId,
    sources: [source],
    groupIds: [o.id],
    lojas: [] as StoreQuoteDTO[],
    id: o.id,
    title: cleanTitle(o.title),
    store: STORES.find((s) => s.slug === o.store)?.name ?? null,
    url: o.url,
    // A foto da página da loja vale mais que o banner da comunidade.
    imageUrl: productImage ?? o.imageUrl,
    priceCardCents: o.priceCardCents,
    priceBasis: o.priceBasis,
    installments: o.installments,
    installmentCents: o.installmentCents,
    interest: o.interest,
    cashCents: o.cashCents,
    listPriceCents: o.listPriceCents,
    freeShipping: o.freeShipping,
    shippingCents: o.shippingCents,
    coupon: o.coupon,
    category: o.category,
    ia: ia
      ? {
          verdict: ia.verdict as Verdict,
          score: ia.score,
          confidence: ia.confidence as OfferAiDTO["confidence"],
          summary: ia.summary,
          pros: asJson<string[]>(ia.pros),
          cons: asJson<string[]>(ia.cons),
          at: ia.createdAt.toISOString(),
        }
      : null,
    categorySource: o.categorySource,
    verifyStatus: o.verifyStatus,
    verifyNote: o.verifyNote,
    verifiedAt: o.verifiedAt?.toISOString() ?? null,
    // Por enquanto a nota do algoritmo (0 a 100); vira a nota única (0 a 10) em `aplicarNota`, depois de agrupar.
    nota: algo.valor,
    notaDetalhe: null as NotaDetalheDTO | null,
    historico: estatisticas(serie, precoDoModo, o.listPriceCents, agora),
    refPromobit: o.refMinCents != null && o.refMaxCents != null ? { minCents: o.refMinCents, maxCents: o.refMaxCents } : null,
    mesmoModelo: modelos.has(o.id) ? { codigo: modelos.get(o.id)!.codigo, lojas: modelos.get(o.id)!.lojas.length } : null,
    curtidas: o.curtidas,
    compensa: compensa(o, rendimento),
    notaParts: algo.partes,
    watched: marca?.watched ?? false,
    snoozedUntil: marca?.snoozedUntil?.toISOString() ?? null,
    alvo: alvo?.slug ? { slug: alvo.slug, name: alvo.name, targetCents: ref?.targetCents ?? null } : null,
    band: alvo?.slug && p?.bandKey && ref?.label ? { key: p.bandKey, label: ref.label, medianCents: ref.medianCents, n: ref.n ?? 0 } : null,
    alvoTetoCents: ref?.ceilingCents ?? null,
    // Só vale com o preço conferido na loja e o produto à venda: preço de post e item esgotado não disparam ouro.
    // Compara o preço em destaque (cartão ou Pix); os avisos que o worker grava continuam pelo cartão.
    alvoAtingido: !!(
      alvo?.slug &&
      ref?.targetCents &&
      precoDoModo &&
      precoDoModo <= ref.targetCents &&
      o.available !== false &&
      o.verifyStatus === "verificado"
    ),
    specs: asJson<OfferSpecs | null>(o.specs),
    available: o.available,
    extra: asJson<OfferExtra | null>(o.extra),
    source,
    sourceKind,
    isActive: o.isActive,
    productActive: o.product ? o.product.isActive : null,
    createdAt: o.createdAt.toISOString(),
    entrouEm: o.createdAt.toISOString(),
    };
  });
  const cards = opts.onlyId != null ? all.map((o) => strip({ ...o, lojas: storeQuotes([o], pref) })) : groupByProduct(all, pref).map(strip);
  const regua = await reguaDePosicao();
  return cards.map((c) => aplicarNota(c, regua)).sort(porNota);
}

/** A nota do algoritmo (0 a 100) e os sinais do modo: com o Pix em destaque e Pix menor que o cartão, o A é refeito pelo Pix. */
function algoritmoDoModo(
  o: { priceCardCents: number | null; cashCents: number | null; nota: number | null; notaParts: Parameters<typeof asJson>[0] },
  p: { nota: number | null; notaParts: Parameters<typeof asJson>[0] } | undefined,
  refAlvo: { targetCents: number | null; ceilingCents: number | null } | undefined,
  refGeral: { medianCents: number | null; n: number } | undefined,
  pref: PrecoPref,
): { valor: number | null; partes: Partes | null } {
  const partes = asJson<Partes>(p ? p.notaParts : o.notaParts) ?? null;
  const guardada = p ? p.nota : o.nota;
  const pix = o.cashCents != null && o.priceCardCents != null && o.cashCents > 0 && o.cashCents < o.priceCardCents ? o.cashCents : null;
  if (pref !== "pix" || pix == null || !partes || partes.A == null) return { valor: guardada, partes };
  // O número do usuário vale para a conta dele; para a nota geral vale o mercado da faixa, nunca o de alguém.
  const ref = p ? { targetCents: refAlvo?.targetCents ?? null, ceilingCents: refAlvo?.ceilingCents ?? null } : mercadoDe(refGeral ?? null);
  const A = pontoA(pix, ref.targetCents, ref.ceilingCents);
  if (A == null) return { valor: guardada, partes };
  const novas: Partes = { ...partes, A: Math.round(A * 100) / 100 };
  return { valor: notaDePartes(novas).nota, partes: novas };
}

/** Troca a nota do algoritmo (0 a 100) do card pela nota única (0 a 10), com o detalhe de como saiu. */
function aplicarNota(c: OfferDTO, regua: Awaited<ReturnType<typeof reguaDePosicao>>): OfferDTO {
  const base = c.notaParts ? notaDePartes(c.notaParts).base : 0;
  const { nota, detalhe } = montarNota({ valor: c.nota, base }, c.ia ? { score: c.ia.score, confidence: c.ia.confidence, verdict: c.ia.verdict } : null, regua);
  return { ...c, nota, notaDetalhe: detalhe };
}

/** Da maior nota para a menor; sem nota por último, os mais novos primeiro. */
export const porNota = (a: { nota: number | null; createdAt: string }, b: { nota: number | null; createdAt: string }) =>
  (b.nota ?? -1) - (a.nota ?? -1) || b.createdAt.localeCompare(a.createdAt);

type Row = OfferDTO & { productId: number | null };
const strip = ({ productId: _p, ...dto }: Row): OfferDTO => {
  void _p;
  return dto;
};

const rank = (o: { verifyStatus: string }) => (o.verifyStatus === "verificado" ? 0 : o.verifyStatus === "pendente" ? 1 : 2);

/**
 * A melhor oferta de cada loja do grupo (conferida primeiro, depois a mais barata), da mais barata para a mais cara.
 * "Mais barata" é no preço em destaque: com o Pix escolhido, vale o Pix (cai no cartão onde a oferta não tem Pix).
 */
export function storeQuotes(g: OfferDTO[], pref: PrecoPref = "cartao"): StoreQuoteDTO[] {
  const byStore = new Map<string, OfferDTO[]>();
  for (const o of g) byStore.set(o.store ?? "", [...(byStore.get(o.store ?? "") ?? []), o]);
  // O mesmo post por um encurtador que não abriu vira "loja não identificada": só entra se não houver loja conhecida.
  if (byStore.size > 1) byStore.delete("");
  return [...byStore.values()]
    .map((list) => {
      const b = [...list].sort((x, y) => (x.available === false ? 1 : 0) - (y.available === false ? 1 : 0) || rank(x) - rank(y) || (valorDe(x, pref) ?? Infinity) - (valorDe(y, pref) ?? Infinity))[0];
      return {
        id: b.id,
        store: b.store,
        title: b.title,
        url: b.url,
        priceCardCents: b.priceCardCents,
        installments: b.installments,
        installmentCents: b.installmentCents,
        interest: b.interest,
        cashCents: b.cashCents,
        freeShipping: b.freeShipping,
        shippingCents: b.shippingCents,
        coupon: b.coupon,
        verifyStatus: b.verifyStatus,
        verifiedAt: b.verifiedAt,
        available: b.available,
        sources: [...new Set(list.map((o) => o.source))],
        createdAt: list.reduce((mx, o) => (o.createdAt > mx ? o.createdAt : mx), b.createdAt),
      };
    })
    .sort((a, b) => (a.available === false ? 1 : 0) - (b.available === false ? 1 : 0) || (valorDe(a, pref) ?? Infinity) - (valorDe(b, pref) ?? Infinity));
}

/**
 * Código do modelo no título (EK241Y, VG279QM5F, 24MS500): letras e números juntos, 5 ou mais caracteres.
 * Medidas e especificações (1080p, 144hz, 900x300mm, 512gb) não contam.
 */
export function modelCode(title: string): string | null {
  const tokens = title.toLowerCase().match(/[a-z0-9]+(?:-[a-z0-9]+)*/g) ?? [];
  const codes = tokens.filter(
    (t) => t.length >= 5 && /[a-z]/.test(t) && /\d/.test(t) && !/^\d+(?:[.,]\d+)?(hz|ms|gb|tb|mb|mm|cm|w|p|k|pol|dpi|mah|fps|v|x\d.*)$/.test(t) && !/^\d+x\d+/.test(t),
  );
  return codes.sort((a, b) => b.length - a.length)[0] ?? null;
}

/**
 * Um card por produto. Ofertas do mesmo produto, na mesma loja ou em lojas diferentes (src/lib/same-product.ts),
 * viram uma só: fica a de preço conferido mais baixo, com as fontes que postaram, a data da mais recente e
 * a lista de lojas para comparar.
 */
export function groupByProduct(list: Row[], pref: PrecoPref = "cartao"): Row[] {
  return clusterSameProduct(list)
    .map((idx) => {
      const g = idx.map((i) => list[i]);
      const best = [...g].sort((a, b) => (a.available === false ? 1 : 0) - (b.available === false ? 1 : 0) || rank(a) - rank(b) || (valorDe(a, pref) ?? Infinity) - (valorDe(b, pref) ?? Infinity))[0];
      return {
        ...best,
        sources: [...new Set(g.map((o) => o.source))],
        groupIds: g.map((o) => o.id),
        lojas: storeQuotes(g, pref),
        watched: g.some((o) => o.watched),
        // A análise de qualquer cópia do produto vale para o card.
        ia: best.ia ?? g.find((o) => o.ia)?.ia ?? null,
        // Sem foto na melhor oferta: vale a foto de outra cópia do mesmo produto.
        imageUrl: best.imageUrl ?? g.find((o) => o.imageUrl)?.imageUrl ?? null,
        createdAt: g.reduce((mx, o) => (o.createdAt > mx ? o.createdAt : mx), best.createdAt),
        // A primeira vez que o produto apareceu (a data "Entrou" do card); o createdAt acima é a postagem mais recente.
        entrouEm: g.reduce((mn, o) => (o.entrouEm < mn ? o.entrouEm : mn), best.entrouEm),
      };
    })
    .sort((a, b) => (b.nota ?? -1) - (a.nota ?? -1) || b.createdAt.localeCompare(a.createdAt));
}

export type StatusDTO = {
  sources: { slug: string; name: string; status: string; note: string | null; lastRunAt: string | null }[];
  /** Escuta do Telegram: grupos ligados e total de grupos e canais achados. */
  telegram: { on: number; total: number } | null;
  /** Só para quem gerencia a IA (src/lib/visao.ts); null para os outros. */
  ai: AiStatus | null;
  /** Fila de conferência: só para quem vê o sistema. */
  pending: number | null;
  /** Coleta nos sites (botão "Pausar coleta"): só para quem vê o sistema ou gerencia as fontes. */
  coleta: { paused: boolean; since: string | null } | null;
  today: number;
  alvos: { slug: string; name: string; targetCents: number | null; ceilingCents: number | null }[];
  /** Comentário geral da IA sobre o momento (worker/ai/radar.ts). */
  radar: RadarDTO | null;
};

export type RadarDTO = {
  manchete: string;
  destaques: { id: number; porque: string; title: string | null; priceCardCents: number | null }[];
  alertas: string[];
  dicas: string[];
  at: string;
};

export async function getStatus(userId: number | null): Promise<StatusDTO> {
  const all = await prisma.source.findMany({ orderBy: { id: "asc" } });
  const tg = all.filter((s) => s.kind === "telegram");
  const src = all.filter((s) => s.kind !== "telegram");
  const pending = await prisma.offer.count({ where: { verifyStatus: "pendente" } });
  const today = await prisma.offer.count({ where: { createdAt: { gte: inicioDoDia() } } });
  const al = userId == null ? [] : await prisma.alvo.findMany({ where: { ownerId: userId, isActive: true, deletedAt: null }, orderBy: { id: "asc" } });
  const radar = await getRadar();
  const coleta = (await getSetting<ColetaState>(COLETA_KEY))?.value;
  return {
    coleta: { paused: coleta?.paused === true, since: coleta?.paused && coleta.at ? new Date(coleta.at).toISOString() : null },
    telegram: tg.length ? { on: tg.filter((s) => s.isActive).length, total: tg.length } : null,
    ai: await getAiStatus(),
    sources: src.map((s) => ({ slug: s.slug, name: s.name, status: s.status, note: s.statusNote, lastRunAt: s.lastRunAt?.toISOString() ?? null })),
    pending,
    today,
    alvos: al.map((a) => ({ slug: a.slug, name: a.name, targetCents: a.targetCents, ceilingCents: a.ceilingCents })),
    radar,
  };
}

type RadarSaved = { radar: { manchete: string; destaques: { id: number; porque: string }[]; alertas: string[]; dicas: string[] }; at: number };

async function getRadar(): Promise<RadarDTO | null> {
  const saved = await getSetting<RadarSaved>("ia_radar");
  if (!saved?.value.radar) return null;
  const r = saved.value.radar;
  const ids = r.destaques.map((d) => d.id);
  const rows = ids.length
    ? (await prisma.offer.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, priceCardCents: true } })).map((x) => ({ id: x.id, title: x.title, p: x.priceCardCents }))
    : [];
  const byId = new Map(rows.map((x) => [x.id, x]));
  return {
    manchete: r.manchete,
    destaques: r.destaques.map((d) => ({ id: d.id, porque: d.porque, title: byId.get(d.id) ? cleanTitle(byId.get(d.id)!.title) : null, priceCardCents: byId.get(d.id)?.p ?? null })),
    alertas: r.alertas,
    dicas: r.dicas,
    at: new Date(saved.value.at).toISOString(),
  };
}
