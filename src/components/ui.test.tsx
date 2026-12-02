import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { OfferDetailDTO } from "@/lib/detail";
import type { HistoricoDTO } from "@/lib/historico";
import type { ReferenciaModelo } from "@/lib/modelo";
import type { OfferDTO, StoreQuoteDTO } from "@/lib/offers";
import { ComoANota } from "./como-a-nota";
import { CompararLojas, spreadText, storeCount } from "./comparar-lojas";
import { CompensaLinha } from "./compensa";
import { Chart } from "./detalhe";
import { HistoricoBloco, SelosHistorico } from "./historico";

function historico(over: Partial<HistoricoDTO> = {}): HistoricoDTO {
  return {
    dias: 10,
    periodoDias: 20,
    medianaCents: 100_000,
    minimoCents: 80_000,
    maximoCents: 120_000,
    maisBaratoQue: 0.9,
    descontoRealPct: 18.5,
    anunciadoPct: 25,
    menorDaSerie: false,
    selo: null,
    medianaDe: "fora-de-promocao",
    diasEmPromocao: 2,
    menorEmPromocao: { cents: 79_900, evento: "Black Friday", dia: "27/11" },
    promocaoAgora: null,
    ...over,
  };
}

function loja(over: Partial<StoreQuoteDTO> = {}): StoreQuoteDTO {
  return {
    id: 1,
    store: "KaBuM!",
    title: "Monitor Dell SE2726HG",
    url: "https://www.kabum.com.br/produto/1",
    priceCardCents: 100_000,
    installments: 10,
    installmentCents: 10_000,
    interest: false,
    cashCents: 90_000,
    freeShipping: true,
    shippingCents: 0,
    coupon: null,
    verifyStatus: "verificado",
    verifiedAt: "2026-12-02T12:00:00.000Z",
    available: true,
    sources: ["Promobit"],
    createdAt: "2026-12-02T12:00:00.000Z",
    ...over,
  };
}

describe("UI: SelosHistorico e HistoricoBloco", () => {
  it("renderiza os selos corretos para cada cenário de histórico", () => {
    expect(renderToStaticMarkup(<SelosHistorico o={{ historico: null }} />)).toBe("");
    expect(renderToStaticMarkup(<SelosHistorico o={{ historico: historico({ selo: "black-fraude" }) }} />)).toContain("Black Fraude?");
    expect(renderToStaticMarkup(<SelosHistorico o={{ historico: historico({ selo: "referencia-inflada" }) }} />)).toContain("&quot;De&quot; inflado?");
    expect(renderToStaticMarkup(<SelosHistorico o={{ historico: historico({ menorDaSerie: true }) }} />)).toContain("Menor em 20 dias");
    expect(renderToStaticMarkup(<SelosHistorico o={{ historico: historico({ menorDaSerie: false, descontoRealPct: 14.6 }) }} />)).toContain("15% abaixo do normal");
    // Menos de 5 dias não gera selo positivo no card.
    expect(renderToStaticMarkup(<SelosHistorico o={{ historico: historico({ dias: 4, menorDaSerie: true }) }} />)).toBe("");
  });

  it("mostra mediana fora de promoção, menor em promoção e referência de mesmo modelo", () => {
    const modelo: ReferenciaModelo = {
      codigo: "SE2726HG",
      lojas: ["KaBuM!", "Amazon"],
      pontos: 6,
      cartao: { menorCents: 99_900, medianaCents: 109_900, menorLoja: "KaBuM!" },
      pix: { menorCents: 89_900, medianaCents: 95_000, menorLoja: "KaBuM!" },
      exemplo: { loja: "KaBuM!", titulo: "Monitor Dell SE2726HG 27" },
    };
    const html = renderToStaticMarkup(
      <HistoricoBloco
        o={{ title: "Monitor Dell SE2726HG", historico: historico(), refPromobit: { minCents: 85_000, maxCents: 115_000 }, curtidas: 42 }}
        modelo={modelo}
      />,
    );
    expect(html).toContain("Mediana fora de promoção");
    expect(html).toContain("Menor em promoção");
    expect(html).toContain("Black Friday, 27/11");
    expect(html).toContain("Mesmo modelo em outras lojas");
    expect(html).toContain("SE2726HG");
    expect(html).toContain("Referência do Promobit");
    expect(html).toContain("42");
  });
});

describe("UI: CompararLojas, storeCount e spreadText", () => {
  const lista = [
    loja({ id: 1, store: "Amazon", priceCardCents: 105_000, freeShipping: true }),
    loja({ id: 2, store: "KaBuM!", priceCardCents: 98_000, freeShipping: false, shippingCents: 4_000 }), // total 1020
    loja({ id: 3, store: "Pichau", priceCardCents: 95_000, available: false }), // esgotada vai por último
    loja({ id: 4, store: null, priceCardCents: 110_000 }),
  ];

  it("conta apenas lojas identificadas e calcula economia", () => {
    expect(storeCount(lista)).toBe(3);
    expect(spreadText([loja({ store: "A", priceCardCents: 100_000 }), loja({ store: "B", priceCardCents: 100_000 })])).toBe("Mesmo preço em todas.");
    const sp = spreadText(lista, "cartao");
    expect(sp).toContain("Economia de");
    expect(sp).toContain("30,00");
  });

  it("ordena pela mais barata disponível (com frete) e coloca esgotada por último", () => {
    const html = renderToStaticMarkup(<CompararLojas lojas={lista} currentId={1} now={Date.now()} />);
    expect(html.indexOf("KaBuM!")).toBeLessThan(html.indexOf("Amazon"));
    expect(html.indexOf("Amazon")).toBeLessThan(html.indexOf("Pichau"));
    expect(html).toContain("Mais barato");
    expect(html).toContain("Esta oferta");
    expect(html).toContain("Esgotado");
  });
});

describe("UI: CompensaLinha e ComoANota", () => {
  it("renderiza estimativa de Pix vs parcelar", () => {
    expect(renderToStaticMarkup(<CompensaLinha c={null} />)).toBe("");
    const html = renderToStaticMarkup(
      <CompensaLinha c={{ melhor: "pix", economiaCents: 4_500, valorPresenteCents: 94_500, rendimentoPct: 1 }} />,
    );
    expect(html).toContain("Pix compensa");
    expect(html).toContain("45,00");
  });

  it("não expõe termos internos (Algoritmo/IA/posição) para quem não gerencia IA", () => {
    const html = renderToStaticMarkup(
      <ComoANota
        nota={8.2}
        d={{ fonte: "mistura", algoritmo: { valor: 75, pos: 0.8, base: 1 }, iaPos: 0.84, pesos: { algoritmo: 1, ia: 1 }, divergente: false, vetoIa: false }}
        iaScore={85}
        iaConfianca="alta"
        pecas={{ historico: true, conferida: true, mercado: true }}
      />,
    );
    expect(html).toContain("Nota do Garimpo");
    expect(html).toContain("8,2");
    expect(html).toContain("Faixa provável");
    expect(html).not.toContain("Algoritmo");
    expect(html).not.toContain("segunda opinião");
  });
});

describe("UI: Chart do Detalhe (tokens de tema e anéis de promoção)", () => {
  it("usa tokens CSS (fill-ink / fill-label) sem cores fixas do modo escuro e marca dias de promoção", () => {
    const detail: OfferDetailDTO = {
      offer: {} as OfferDTO,
      history: [
        { day: "2026-11-26", cents: 95_000, evento: "Black Friday" },
        { day: "2026-12-01", cents: 110_000, evento: null },
        { day: "2026-12-02", cents: 105_000, evento: null },
      ],
      stats: { medianCents: 108_000, medianaDe: "todos", minPrevCents: 95_000, minPrevDay: "2026-11-26", alvoCents: 90_000, tetoCents: 120_000, points: 3 },
      parts: null,
      ladder: [],
      heat: [],
      insight: null,
      modelo: null,
    };
    const html = renderToStaticMarkup(<Chart d={detail} />);
    expect(html).toContain('class="fill-ink"');
    expect(html).toContain('class="fill-label"');
    expect(html).toContain('fill="none"');
    expect(html).toContain("dia de promoção (Black Friday)");
    expect(html).not.toContain("#ECEDEE");
    expect(html).not.toContain("#8E949C");
  });
});
