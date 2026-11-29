import { describe, expect, it } from "vitest";
import { blocos, cuponsDoPost, juntarCupons, type LinhaCupom } from "./lote";
import { notasDaOferta, type OfertaNota, type RefFaixa } from "./score/nota-oferta";

const linha = (over: Partial<LinhaCupom>): LinhaCupom => ({
  key: "k",
  store: "amazon",
  code: "BLACK10",
  title: "t",
  discount_kind: null,
  discount_value: null,
  cap_cents: null,
  min_cents: null,
  conditions: [],
  url: null,
  post_url: null,
  offer_ids: [],
  source_names: [],
  for_product: null,
  first_seen_at: "2026-11-27T10:00:00.000Z",
  last_seen_at: "2026-11-27T10:00:00.000Z",
  ...over,
});

describe("blocos", () => {
  it("divide sem perder nem repetir", () => {
    expect(blocos([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(blocos([], 500)).toEqual([]);
  });
});

describe("juntarCupons: a mesma regra do on conflict, antes do insert", () => {
  it("o mesmo cupom em vários posts vira uma linha só", () => {
    const out = juntarCupons([
      linha({ title: "primeiro", discount_kind: "pct", discount_value: 10, offer_ids: [1], source_names: ["A"], conditions: ["app"], url: "https://a" }),
      linha({ title: "segundo", offer_ids: [2, 1], source_names: ["B", "A"], conditions: ["app", "1ª compra"], first_seen_at: "2026-11-26T10:00:00.000Z" }),
      linha({ key: "outro", offer_ids: [3] }),
    ]);
    expect(out).toHaveLength(2);
    const k = out.find((l) => l.key === "k")!;
    expect(k.title).toBe("segundo"); // título do último
    expect(k.discount_kind).toBe("pct"); // o último não tinha: fica o que já havia
    expect(k.discount_value).toBe(10);
    expect(k.url).toBe("https://a");
    expect(k.offer_ids).toEqual([1, 2]);
    expect(k.source_names).toEqual(["A", "B"]);
    expect(k.conditions).toEqual(["app", "1ª compra"]);
    expect(k.first_seen_at).toBe("2026-11-26T10:00:00.000Z");
    expect(k.last_seen_at).toBe("2026-11-27T10:00:00.000Z");
  });

  it("o desconto de um post mais novo substitui o antigo", () => {
    const [k] = juntarCupons([linha({ discount_value: 10, discount_kind: "pct" }), linha({ discount_value: 15, discount_kind: "pct" })]);
    expect(k.discount_value).toBe(15);
  });
});

describe("cuponsDoPost", () => {
  const base = { offerId: 7, title: "Notebook X por R$ 2.999", text: "Notebook X por R$ 2.999 com o cupom BLACK10", store: "amazon", url: "https://t.me/canal/1", postUrl: null };
  it("post de produto sem código não gera cupom", () => {
    expect(cuponsDoPost({ ...base, isCoupon: false, code: null }, "Canal")).toEqual([]);
  });
  it("post de produto com código: o cupom vale para o produto, sem link de canal", () => {
    const [c] = cuponsDoPost({ ...base, isCoupon: false, code: "BLACK10", seenAt: new Date("2026-11-27T10:00:00Z") }, "Canal");
    expect(c.code).toBe("BLACK10");
    expect(c.for_product).toBe(base.title);
    expect(c.url).toBeNull();
    expect(c.offer_ids).toEqual([7]);
    expect(c.source_names).toEqual(["Canal"]);
    expect(c.first_seen_at).toBe("2026-11-27T10:00:00.000Z");
  });
});

describe("notasDaOferta", () => {
  const o: OfertaNota = {
    id: 1,
    store: "kabum",
    priceCardCents: 80000,
    listPriceCents: null,
    refMinCents: null,
    refMaxCents: null,
    freeShipping: true,
    shippingCents: null,
    alvoId: 10,
    bandKey: "27",
    verifyStatus: "verificado",
    available: true,
  };
  const refs: Record<string, RefFaixa> = {
    "10:27": { medianCents: 100000, n: 8, targetCents: 85000, ceilingCents: 115000, label: "27\"" },
    "20:27": { medianCents: 100000, n: 8, targetCents: 85000, ceilingCents: 115000, label: "27\"" },
  };
  const refDe = (a: number, b: string) => refs[`${a}:${b}`] ?? null;

  it("geral pelo mercado da faixa e a de cada conta pelo preço-alvo dela, com o primeiro Alvo atingido", () => {
    const n = notasDaOferta(o, [], refDe, [
      { userId: 5, alvoId: 20, bandKey: "27", hitAt: null },
      { userId: 6, alvoId: 20, bandKey: "27", hitAt: new Date() },
      { userId: 7, alvoId: null, bandKey: null, hitAt: null },
    ], { geral: true, agora: Date.now() });
    expect(n.geral?.nota).not.toBeNull();
    expect(n.donos.map((d) => [d.userId, d.firstHit])).toEqual([[5, true], [6, false]]);
    expect(n.donos[0].ref?.label).toBe("27\"");
  });

  it("preço não conferido na loja não é Alvo atingido; só as contas, sem a geral", () => {
    const n = notasDaOferta({ ...o, verifyStatus: "pendente" }, [], refDe, [{ userId: 5, alvoId: 20, bandKey: "27", hitAt: null }], { geral: false, agora: Date.now() });
    expect(n.geral).toBeNull();
    expect(n.donos[0].firstHit).toBe(false);
  });
});
