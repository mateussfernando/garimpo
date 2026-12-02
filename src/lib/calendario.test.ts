import { describe, expect, it } from "vitest";
import { montarCalendario } from "./calendario";

const vistos = new Map([
  ["11-11:2026-11-10", { ofertas: 1200, precos: 1466 }],
  ["black-friday:2026-11-20", { ofertas: 21000, precos: 8434 }],
]);

describe("calendário da página", () => {
  it("fora de promoção: o próximo evento e quantos dias faltam; o que passou com o que o Garimpo viu", () => {
    const c = montarCalendario(Date.parse("2026-12-02T15:00:00Z"), vistos, "2026-11-11");
    expect(c.hoje).toBe("2026-12-02");
    expect(c.agora).toBeNull();
    expect(c.proximo).toMatchObject({ nome: "12.12", estado: "vem", dias: 9 });
    expect(c.anos.map((a) => a.ano)).toEqual([2026, 2027]);
    const bf = c.anos[0].eventos.find((e) => e.slug === "black-friday")!;
    expect(bf).toMatchObject({ estado: "passou", dias: null, visto: { ofertas: 21000, precos: 8434 } });
    // Antes de o Garimpo existir (11/11/2026), não há o que mostrar.
    expect(c.anos[0].eventos.find((e) => e.slug === "prime-day")!.visto).toBeNull();
    // O futuro não tem números.
    expect(c.anos[1].eventos.every((e) => e.estado === "vem" && e.visto === null)).toBe(true);
  });

  it("durante um evento: o evento de agora e quantos dias faltam para acabar", () => {
    const c = montarCalendario(Date.parse("2026-11-27T15:00:00Z"), vistos, "2026-11-11");
    expect(c.agora).toMatchObject({ nome: "Black Friday", estado: "agora", dias: 4, visto: { ofertas: 21000, precos: 8434 } });
    expect(c.proximo?.nome).toBe("12.12");
  });
});
