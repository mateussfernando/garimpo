import { describe, expect, it } from "vitest";
import { EVENTOS, blackFriday, descreverPeriodo, diaDosPais, diaSP, eventoDoDia } from "./eventos";

describe("calendário de promoções", () => {
  it("Black Friday: a sexta depois da quarta quinta-feira de novembro", () => {
    expect(blackFriday(2025)).toBe("2025-11-28");
    expect(blackFriday(2026)).toBe("2026-11-27");
    expect(blackFriday(2027)).toBe("2027-11-26");
    expect(blackFriday(2028)).toBe("2028-11-24");
  });

  it("o período da Black Friday vai da semana anterior até o dia depois da Cyber Monday", () => {
    const bf = EVENTOS.find((e) => e.slug === "black-friday" && e.inicio.startsWith("2026"))!;
    expect([bf.inicio, bf.fim]).toEqual(["2026-11-20", "2026-12-01"]);
  });

  it("Dia dos Pais: o segundo domingo de agosto, com a semana antes", () => {
    expect(diaDosPais(2026)).toBe("2026-08-09");
    expect(diaDosPais(2027)).toBe("2027-08-08");
    const pais = EVENTOS.find((e) => e.slug === "dia-dos-pais" && e.inicio.startsWith("2026"))!;
    expect([pais.inicio, pais.fim]).toEqual(["2026-08-02", "2026-08-09"]);
  });

  it("a lista do usuário (02/12): todos os eventos de um ano, cada um com o seu foco", () => {
    const nomes = EVENTOS.filter((e) => e.inicio.startsWith("2027")).map((e) => e.nome);
    expect(nomes).toEqual([
      "Liquidações de Janeiro",
      "Semana do Consumidor",
      "Dia dos Pais",
      "8.8",
      "Semana do Brasil",
      "9.9",
      "Dia das Crianças",
      "10.10",
      "11.11",
      "Black Friday",
      "12.12",
      "Saldões de fim de ano",
    ]);
    expect(EVENTOS.every((e) => e.foco.length > 10 && e.inicio <= e.fim)).toBe(true);
    expect(eventoDoDia("2027-01-10")?.nome).toBe("Liquidações de Janeiro");
    expect(eventoDoDia("2026-12-28")?.nome).toBe("Saldões de fim de ano");
    // Dois ao mesmo tempo: vale o que começou antes.
    expect(eventoDoDia("2027-10-10")?.nome).toBe("Dia das Crianças");
  });

  it("acha o evento do dia, no fuso de São Paulo", () => {
    expect(eventoDoDia("2026-11-11")?.nome).toBe("11.11");
    expect(eventoDoDia("2026-11-27")?.nome).toBe("Black Friday");
    expect(eventoDoDia("2026-12-02")).toBeNull();
    expect(eventoDoDia("2026-12-12")?.nome).toBe("12.12");
    expect(eventoDoDia("2026-07-03")?.nome).toBe("Prime Day");
    expect(eventoDoDia("2027-03-15")?.nome).toBe("Semana do Consumidor");
    // 11/12 às 01:00 em UTC ainda é 10/12 em São Paulo: fora do 12.12.
    expect(diaSP(Date.parse("2026-12-11T01:00:00Z"))).toBe("2026-12-10");
    expect(eventoDoDia(Date.parse("2026-12-11T01:00:00Z"))).toBeNull();
  });

  it("descreve o período para a IA", () => {
    expect(descreverPeriodo(Date.parse("2026-12-02T15:00:00Z"))).toBe(
      "02/12/2026, fora de período de promoção; a última foi Black Friday (20/11 a 01/12); a próxima é 12.12, a partir de 11/12",
    );
    expect(descreverPeriodo(Date.parse("2026-11-27T15:00:00Z"))).toBe(
      "27/11/2026, durante Black Friday (20/11 a 01/12; foco: o maior evento do ano, em todas as categorias; a Cyber Monday (30/11) puxa tecnologia, games e software)",
    );
  });
});
