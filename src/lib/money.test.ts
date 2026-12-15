import { describe, expect, it } from "vitest";
import { formatBRL, normalize, parseBRL } from "./money";

describe("money: parseBRL, formatBRL e normalize", () => {
  it("converte formatos BR e US para centavos inteiros", () => {
    expect(parseBRL("1.299,90")).toBe(129_990);
    expect(parseBRL("1299,90")).toBe(129_990);
    expect(parseBRL("1.299")).toBe(129_900);
    expect(parseBRL("59")).toBe(5_900);
    expect(parseBRL("12,5")).toBe(1_250);
    expect(parseBRL("199.90")).toBe(19_990);
    // Como o JavaScript escreve 1299,90 e 51,50 (feeds e JSON-LD): não é ponto de milhar.
    expect(parseBRL("1299.9")).toBe(129_990);
    expect(parseBRL("51.5")).toBe(5_150);
    expect(parseBRL(" 1.099,00 ")).toBe(109_900);
  });

  it("recusa valores zerados ou inválidos", () => {
    expect(parseBRL("0")).toBeNull();
    expect(parseBRL("0,00")).toBeNull();
    expect(parseBRL("12,345")).toBeNull();
    expect(parseBRL("")).toBeNull();
    expect(parseBRL("R$ 100")).toBeNull();
  });

  it("formata em reais ou traço e normaliza texto para busca", () => {
    expect(formatBRL(null)).toBe("—");
    expect(formatBRL(undefined)).toBe("—");
    expect(formatBRL(129_990)).toContain("1.299,90");
    expect(normalize("  Promoção   Ágil  ÉPOCA  ")).toBe("promocao agil epoca");
  });
});
