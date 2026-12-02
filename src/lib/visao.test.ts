import { describe, expect, it } from "vitest";
import type { CupomDTO } from "./cupons";
import type { OfferDetailDTO } from "./detail";
import type { OfferDTO, StatusDTO } from "./offers";
import type { Quem } from "./sessao";
import { cupomVisivel, detalheVisivel, ofertaVisivel, statusVisivel } from "./visao";

const ofertaBase: OfferDTO = {
  id: 42,
  title: "Monitor Dell SE2726HG",
  store: "Amazon",
  url: "https://www.amazon.com.br/dp/B0TEST1234",
  imageUrl: null,
  priceCardCents: 109_900,
  priceBasis: "parcelado",
  installments: 10,
  installmentCents: 10_990,
  interest: false,
  cashCents: 99_900,
  listPriceCents: 129_900,
  freeShipping: true,
  shippingCents: 0,
  coupon: null,
  category: "monitor",
  ia: {
    verdict: "excelente",
    score: 92,
    confidence: "alta",
    summary: "Excelente preço no cartão",
    pros: ["10x sem juros"],
    cons: [],
    at: "2026-12-02T12:00:00.000Z",
  },
  categorySource: "regra",
  verifyStatus: "nao_verificado",
  verifyNote: "a loja respondeu 403",
  verifiedAt: null,
  nota: 8.5,
  notaDetalhe: {
    fonte: "mistura",
    algoritmo: { valor: 70, pos: 0.7, base: 1 },
    iaPos: 1,
    pesos: { algoritmo: 1, ia: 1 },
    divergente: false,
    vetoIa: false,
  },
  historico: null,
  refPromobit: null,
  mesmoModelo: null,
  curtidas: null,
  compensa: null,
  notaParts: { A: 0.7, C: 1, F: 1 },
  watched: false,
  snoozedUntil: null,
  alvo: null,
  band: null,
  alvoTetoCents: null,
  alvoAtingido: false,
  specs: null,
  available: true,
  extra: null,
  source: "Canal Secreto VIP",
  sourceKind: "telegram",
  sources: ["Canal Secreto VIP", "Promobit"],
  groupIds: [42],
  lojas: [
    {
      id: 42,
      store: "Amazon",
      title: "Monitor Dell SE2726HG",
      url: "https://www.amazon.com.br/dp/B0TEST1234",
      priceCardCents: 109_900,
      installments: 10,
      installmentCents: 10_990,
      interest: false,
      cashCents: 99_900,
      freeShipping: true,
      shippingCents: 0,
      coupon: null,
      verifyStatus: "nao_verificado",
      verifiedAt: null,
      available: true,
      sources: ["Canal Secreto VIP", "Pelando"],
      createdAt: "2026-12-02T11:00:00.000Z",
    },
  ],
  isActive: true,
  productActive: true,
  createdAt: "2026-12-02T11:00:00.000Z",
  entrouEm: "2026-12-02T10:00:00.000Z",
};

const privados = new Set(["Canal Secreto VIP", "Outro Grupo Privado"]);

describe("visao: ofertaVisivel e detalheVisivel", () => {
  it("esconde grupos privados do Telegram, detalhes internos e toda a IA quando faltam permissões", () => {
    const out = ofertaVisivel(ofertaBase, { internos: false, ia: false, privados });
    expect(out.ia).toBeNull();
    // Nota refeita só com a posição do algoritmo (0,7 -> 7,0), sem vazar iaPos.
    expect(out.nota).toBe(7);
    expect(out.notaDetalhe?.fonte).toBe("algoritmo");
    expect(out.notaDetalhe?.iaPos).toBeNull();
    // Nomes privados viram "Grupo do Telegram"; públicos continuam visíveis.
    expect(out.source).toBe("Grupo do Telegram");
    expect(out.sources).toEqual(["Grupo do Telegram", "Promobit"]);
    expect(out.lojas[0].sources).toEqual(["Grupo do Telegram", "Pelando"]);
    expect(out.verifyNote).toBe("não deu para conferir o preço na loja");
  });

  it("mantém tudo intacto para quem tem detalhes internos e visão de IA", () => {
    const out = ofertaVisivel(ofertaBase, { internos: true, ia: true, privados });
    expect(out.ia?.score).toBe(92);
    expect(out.nota).toBe(8.5);
    expect(out.notaDetalhe?.iaPos).toBe(1);
    expect(out.source).toBe("Canal Secreto VIP");
    expect(out.verifyNote).toBe("a loja respondeu 403");
  });

  it("anonimiza heat e remove insight no Detalhe sem permissões", () => {
    const detail: OfferDetailDTO = {
      offer: ofertaBase,
      history: [],
      stats: { medianCents: null, medianaDe: "todos", minPrevCents: null, minPrevDay: null, alvoCents: null, tetoCents: null, points: 0 },
      parts: ofertaBase.notaParts,
      ladder: [],
      heat: [
        { source: "Canal Secreto VIP", kind: "telegram", at: "2026-12-02T11:00:00.000Z" },
        { source: "Outro Grupo Privado", kind: "telegram", at: "2026-12-02T10:30:00.000Z" },
        { source: "Promobit", kind: "comunidade", at: "2026-12-02T10:00:00.000Z" },
      ],
      insight: { veredito: "comprar", confianca: "alta", resumo: "Bom preço", motivos: ["Histórico"], geradoEm: "2026-12-02T12:00:00.000Z", provedor: "claude-cli" },
      modelo: null,
    };
    const out = detalheVisivel(detail, { internos: false, ia: false, privados });
    expect(out.insight).toBeNull();
    expect(out.heat.map((h) => h.source)).toEqual(["Grupo do Telegram", "Grupo do Telegram", "Promobit"]);
  });
});

describe("visao: cupomVisivel", () => {
  const cupom: CupomDTO = {
    id: 1,
    store: "KaBuM!",
    storeSlug: "kabum",
    code: "TECH10",
    title: "10% OFF",
    discountKind: "pct",
    discountValue: 10,
    capCents: null,
    minCents: null,
    conditions: [],
    url: "https://www.kabum.com.br/",
    postUrl: "https://t.me/canalsecreto/123",
    mentions: 2,
    sources: ["Canal Secreto VIP", "Pelando"],
    forProduct: null,
    firstSeenAt: "2026-12-02T10:00:00.000Z",
    lastSeenAt: "2026-12-02T11:00:00.000Z",
  };

  it("remove postUrl e anonimiza fontes privadas sem detalhes_internos", () => {
    const sem = cupomVisivel(cupom, { internos: false, ia: false, privados });
    expect(sem.postUrl).toBeNull();
    expect(sem.sources).toEqual(["Grupo do Telegram", "Pelando"]);

    const com = cupomVisivel(cupom, { internos: true, ia: false, privados });
    expect(com.postUrl).toBe("https://t.me/canalsecreto/123");
    expect(com.sources).toEqual(["Canal Secreto VIP", "Pelando"]);
  });
});

describe("visao: statusVisivel", () => {
  const statusBase: StatusDTO = {
    sources: [{ slug: "pelando", name: "Pelando", status: "ok", note: null, lastRunAt: null }],
    telegram: { on: 10, total: 15 },
    ai: {
      provider: "claude-cli",
      choice: "claude",
      callsTodayBy: { "claude-cli": 12 },
      paused: false,
      spentUsd: 1.5,
      spentTodayUsd: 0.2,
      callsToday: 12,
      limits: null,
      run: null,
    },
    pending: 42,
    coleta: { paused: false, since: null },
    today: 120,
    alvos: [],
    radar: { manchete: "Dia calmo", destaques: [], alertas: [], dicas: [], at: "2026-12-02T12:00:00.000Z" },
  };

  const conta = (permissoes: Quem["permissoes"]): Quem => ({
    id: 2,
    name: "Usuário",
    email: "u@example.com",
    image: null,
    cargo: { id: 2, slug: "usuario", nome: "Usuário" },
    permissoes,
  });

  it("filtra ai, sources, telegram, pending, coleta e radar conforme cada permissão", () => {
    const basico = statusVisivel(statusBase, conta(["ofertas.ver"]));
    expect(basico.ai).toBeNull();
    expect(basico.sources).toEqual([]);
    expect(basico.telegram).toBeNull();
    expect(basico.pending).toBeNull();
    expect(basico.coleta).toBeNull();
    expect(basico.radar).toBeNull();
    expect(basico.today).toBe(120);

    const soFontes = statusVisivel(statusBase, conta(["ofertas.ver", "fontes.gerenciar", "ia.analises.ver"]));
    expect(soFontes.coleta).toEqual({ paused: false, since: null });
    expect(soFontes.radar?.manchete).toBe("Dia calmo");
    expect(soFontes.ai).toBeNull();
    expect(soFontes.pending).toBeNull();

    const admin = statusVisivel(statusBase, conta(["ofertas.ver", "sistema.ver", "ia.gerenciar", "ia.analises.ver"]));
    expect(admin.ai?.callsToday).toBe(12);
    expect(admin.pending).toBe(42);
    expect(admin.telegram).toEqual({ on: 10, total: 15 });
    expect(admin.sources).toHaveLength(1);
  });
});
