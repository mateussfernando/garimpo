import { describe, expect, it } from "vitest";
import { mesmaOrigem, pode, type Usuario } from "./sessao";

function req(method: string, headers: Record<string, string> = {}) {
  return new Request("http://localhost:3333/api/alvos", { method, headers });
}

describe("sessao: mesmaOrigem (proteção CSRF)", () => {
  it("libera métodos somente leitura mesmo sem cabeçalho Origin", () => {
    expect(mesmaOrigem(req("GET"))).toBe(true);
    expect(mesmaOrigem(req("HEAD"))).toBe(true);
    expect(mesmaOrigem(req("OPTIONS"))).toBe(true);
  });

  it("recusa mutações sem Origin ou com Origin inválido", () => {
    expect(mesmaOrigem(req("POST", { host: "localhost:3333" }))).toBe(false);
    expect(mesmaOrigem(req("PATCH", { host: "localhost:3333", origin: "nao-e-url" }))).toBe(false);
    expect(mesmaOrigem(req("DELETE", { host: "localhost:3333", origin: "null" }))).toBe(false);
  });

  it("aceita quando Origin bate com host ou x-forwarded-host", () => {
    expect(mesmaOrigem(req("POST", { host: "localhost:3333", origin: "http://localhost:3333" }))).toBe(true);
    expect(mesmaOrigem(req("PATCH", { host: "192.168.0.10:3333", origin: "http://192.168.0.10:3333" }))).toBe(true);
    expect(
      mesmaOrigem(req("DELETE", { host: "internal:3000", "x-forwarded-host": "garimpo.app", origin: "https://garimpo.app" })),
    ).toBe(true);
  });

  it("recusa quando host ou porta divergem", () => {
    expect(mesmaOrigem(req("POST", { host: "localhost:3333", origin: "http://evil.example" }))).toBe(false);
    expect(mesmaOrigem(req("POST", { host: "localhost:3333", origin: "http://localhost:3000" }))).toBe(false);
    expect(
      mesmaOrigem(req("POST", { host: "garimpo.app", "x-forwarded-host": "garimpo.app", origin: "https://garimpo.app.evil.com" })),
    ).toBe(false);
  });
});

describe("sessao: pode", () => {
  it("confere a permissão na conta e retorna false para null", () => {
    const u: Pick<Usuario, "permissoes"> = { permissoes: ["ofertas.ver", "alvos.proprios"] };
    expect(pode(u, "ofertas.ver")).toBe(true);
    expect(pode(u, "ia.gerenciar")).toBe(false);
    expect(pode(null, "ofertas.ver")).toBe(false);
  });
});
