import { describe, expect, it } from "vitest";
import { ehSemCota, fimDaCota, marcarSemCota, temCota } from "./cota";

const MSG = "Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 137h48m31s.";

describe("cota do provedor", () => {
  it("reconhece a mensagem do agy (28/11) e não confunde com outro erro", () => {
    expect(ehSemCota(MSG)).toBe(true);
    expect(ehSemCota("Request timed out")).toBe(false);
  });

  it("lê quando a cota volta", () => {
    expect(fimDaCota(MSG, 0)).toBe(((137 * 60 + 48) * 60 + 31) * 1000);
    expect(fimDaCota("Resets in 12m", 0)).toBe(12 * 60 * 1000);
    expect(fimDaCota("Resets in 2d 3h", 0)).toBe((2 * 24 + 3) * 3600 * 1000);
    expect(fimDaCota("quota reached", 0)).toBe(3600 * 1000); // sem prazo: tenta de novo em 1 h
  });

  it("o provedor sem cota fica de fora até ela voltar; avisa uma vez só", () => {
    const ate = Date.now() + 60_000;
    expect(temCota("teste")).toBe(true);
    expect(marcarSemCota("teste", ate)).toBe(true);
    expect(marcarSemCota("teste", ate)).toBe(false);
    expect(temCota("teste")).toBe(false);
    expect(temCota("teste", ate + 1)).toBe(true);
  });
});
