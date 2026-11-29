import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { codigoDoRetorno, novoPkce, urlDeAutorizacao } from "./mercadolivre";

describe("OAuth do Mercado Livre", () => {
  it("PKCE S256: o desafio é o SHA-256 do verificador em base64url", () => {
    const { verifier, challenge } = novoPkce();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    const esperado = createHash("sha256").update(verifier).digest("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    expect(challenge).toBe(esperado);
  });

  it("URL de autorização do Brasil com PKCE e state", () => {
    const u = new URL(urlDeAutorizacao({ clientId: "123", redirectUri: "https://localhost/garimpo/ml", state: "abc", challenge: "xyz" }));
    expect(u.origin + u.pathname).toBe("https://auth.mercadolivre.com.br/authorization");
    expect(Object.fromEntries(u.searchParams)).toEqual({
      response_type: "code",
      client_id: "123",
      redirect_uri: "https://localhost/garimpo/ml",
      state: "abc",
      code_challenge: "xyz",
      code_challenge_method: "S256",
    });
  });

  it("acha o code no endereço de retorno colado (ou o code puro)", () => {
    expect(codigoDoRetorno("https://localhost/garimpo/ml?code=TG-61828b7fffcc9a001b4bc890-314029626&state=ABC1234")).toEqual({
      code: "TG-61828b7fffcc9a001b4bc890-314029626",
      state: "ABC1234",
    });
    expect(codigoDoRetorno(" TG-61828b7fffcc9a001b4bc890-314029626 ")).toEqual({ code: "TG-61828b7fffcc9a001b4bc890-314029626", state: null });
    expect(codigoDoRetorno("https://localhost/garimpo/ml?error=access_denied")).toBeNull();
    expect(codigoDoRetorno("qualquer coisa")).toBeNull();
  });
});
