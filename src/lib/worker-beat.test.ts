import { describe, expect, it } from "vitest";
import { LIMITE_SEM_SINAL_MS, estadoDoSelo, workerVivo } from "./worker-beat";

describe("sinal de vida do worker", () => {
  const agora = Date.parse("2026-11-27T12:00:00Z");

  it("vivo com sinal recente, parado sem sinal ou com sinal velho", () => {
    expect(workerVivo(new Date(agora - 20_000), agora)).toBe(true);
    expect(workerVivo(new Date(agora - LIMITE_SEM_SINAL_MS + 1), agora)).toBe(true);
    expect(workerVivo(new Date(agora - LIMITE_SEM_SINAL_MS), agora)).toBe(false);
    expect(workerVivo(null, agora)).toBe(false);
    expect(workerVivo(undefined, agora)).toBe(false);
  });

  it("aceita o sinal como texto ISO e recusa data inválida", () => {
    expect(workerVivo("2026-11-27T11:59:50Z", agora)).toBe(true);
    expect(workerVivo("2026-11-27T11:50:00Z", agora)).toBe(false);
    expect(workerVivo("não é data", agora)).toBe(false);
  });
});

describe("estado do selo", () => {
  it("sem conexão é reconectando, mesmo com o worker vivo", () => {
    expect(estadoDoSelo(false, true)).toBe("reconectando");
    expect(estadoDoSelo(false, false)).toBe("reconectando");
    expect(estadoDoSelo(false, null)).toBe("reconectando");
  });

  it("conectado com o worker parado é sem coleta", () => {
    expect(estadoDoSelo(true, false)).toBe("sem-coleta");
  });

  it("conectado com o worker vivo, ou ainda sem resposta, é ao vivo", () => {
    expect(estadoDoSelo(true, true)).toBe("vivo");
    expect(estadoDoSelo(true, null)).toBe("vivo");
  });
});
