import { describe, expect, it } from "vitest";
import type { PontoPreco } from "@/lib/historico";
import { notasDaOferta, type OfertaNota, type RefFaixa } from "./nota-oferta";

const DIA = 86_400_000;
const AGORA = new Date("2026-10-20T15:00:00Z").getTime();

function oferta(over: Partial<OfertaNota> = {}): OfertaNota {
  return {
    id: 1,
    store: "kabum",
    priceCardCents: 90_000,
    listPriceCents: 120_000,
    refMinCents: null,
    refMaxCents: null,
    freeShipping: true,
    shippingCents: 0,
    alvoId: 10,
    bandKey: "27-qhd",
    verifyStatus: "verificado",
    available: true,
    ...over,
  };
}

const refSistema: RefFaixa = {
  medianCents: 100_000,
  n: 8,
  // Preço-alvo manual de um admin (R$ 500) NÃO pode entrar na nota geral: só o mercado (85%/115% da mediana).
  targetCents: 50_000,
  ceilingCents: 60_000,
  label: '27" QHD',
};

describe("notasDaOferta", () => {
  it("usa o mercado da faixa na nota geral e o preço-alvo próprio na nota de cada conta", () => {
    const refUsuario: RefFaixa = { medianCents: 100_000, n: 8, targetCents: 92_000, ceilingCents: 110_000, label: '27" QHD' };
    const refDe = (alvoId: number) => (alvoId === 10 ? refSistema : alvoId === 20 ? refUsuario : null);

    const res = notasDaOferta(
      oferta({ priceCardCents: 90_000 }),
      [],
      refDe,
      [{ userId: 2, alvoId: 20, bandKey: "27-qhd", hitAt: null }],
      { geral: true, agora: AGORA },
    );

    // Geral: 900 contra mercado 850..1150 -> A = 0,83 (não 0, que daria contra o teto manual 600).
    expect(res.geral?.parts.A).toBeCloseTo(0.83, 2);
    expect(res.geral?.nota).toBeGreaterThan(85);

    // Usuário 2: 900 <= target 920 -> A = 1 e firstHit = true.
    expect(res.donos).toHaveLength(1);
    expect(res.donos[0].parts.A).toBe(1);
    expect(res.donos[0].firstHit).toBe(true);
  });

  it("só dispara firstHit quando a oferta está conferida, disponível e ainda não teve hitAt", () => {
    const refUsuario: RefFaixa = { medianCents: 100_000, n: 8, targetCents: 95_000, ceilingCents: 115_000, label: '27" QHD' };
    const refDe = () => refUsuario;

    const naoVerificada = notasDaOferta(
      oferta({ verifyStatus: "nao_verificado" }),
      [],
      refDe,
      [{ userId: 2, alvoId: 20, bandKey: "27-qhd", hitAt: null }],
      { geral: false, agora: AGORA },
    );
    expect(naoVerificada.geral).toBeNull();
    expect(naoVerificada.donos[0].firstHit).toBe(false);

    const esgotada = notasDaOferta(
      oferta({ available: false }),
      [],
      refDe,
      [{ userId: 2, alvoId: 20, bandKey: "27-qhd", hitAt: null }],
      { geral: false, agora: AGORA },
    );
    expect(esgotada.donos[0].firstHit).toBe(false);

    const jaBateu = notasDaOferta(
      oferta(),
      [],
      refDe,
      [{ userId: 2, alvoId: 20, bandKey: "27-qhd", hitAt: new Date(AGORA - DIA) }],
      { geral: false, agora: AGORA },
    );
    expect(jaBateu.donos[0].firstHit).toBe(false);
  });

  it("calcula D pelo histórico próprio ou cai na referência do Promobit quando não há série", () => {
    const pontos: PontoPreco[] = [1, 2, 3, 4, 5].map((d) => ({ t: AGORA - d * DIA, cents: 110_000 }));
    const comHistorico = notasDaOferta(
      oferta({ alvoId: null, bandKey: null, priceCardCents: 90_000 }),
      pontos,
      () => null,
      [],
      { geral: true, agora: AGORA },
    );
    expect(comHistorico.geral?.parts.D).toBe(1);
    expect(comHistorico.geral?.nota).toBe(100);

    const comPromobit = notasDaOferta(
      oferta({ alvoId: null, bandKey: null, priceCardCents: 90_000, refMinCents: 90_000, refMaxCents: 120_000 }),
      [],
      () => null,
      [],
      { geral: true, agora: AGORA },
    );
    // Referência do Promobit é puxada para o meio: 0.5 + (1 - 0.5) * 0.5 = 0.75.
    expect(comPromobit.geral?.parts.D).toBe(0.75);
    expect(comPromobit.geral?.nota).toBeGreaterThan(80);
  });
});
