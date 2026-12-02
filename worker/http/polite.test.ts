import { afterEach, describe, expect, it } from "vitest";
import { __test, type FetchResult } from "./polite";

const res = (body: string): FetchResult => ({ url: "https://exemplo.com.br/", status: 200, body, location: null });

afterEach(() => __test.clear());

describe("coleta educada", () => {
  it("pausa vale para o domínio inteiro, não só para o host", () => {
    expect(__test.siteOf("www.kabum.com.br")).toBe("kabum.com.br");
    expect(__test.siteOf("s.shopee.com.br")).toBe("shopee.com.br");
    expect(__test.siteOf("api.mercadolibre.com")).toBe("mercadolibre.com");
    expect(__test.siteOf("amzn.to")).toBe("amzn.to");
    expect(__test.siteOf("www.amazon.com.br.")).toBe("amazon.com.br");
  });

  it("remove entradas vencidas do cache e respeita teto de quantidade e bytes", () => {
    const t0 = 1_000_000;
    __test.cacheSet("follow a", res("a".repeat(100)), 10_000, t0);
    __test.cacheSet("follow b", res("b".repeat(100)), 60_000, t0);
    expect(__test.stats()).toEqual({ cacheSize: 2, cacheBytes: 400, chainsSize: 0 });

    // Depois do TTL de "a", só "b" fica no cache.
    __test.pruneCache(t0 + 15_000);
    expect(__test.stats()).toEqual({ cacheSize: 1, cacheBytes: 200, chainsSize: 0 });

    // Teto de bytes expulsa os mais antigos até caber.
    __test.cacheSet("follow c", res("c".repeat(150)), 60_000, t0 + 16_000, { maxBytes: 400 });
    expect(__test.stats()).toEqual({ cacheSize: 1, cacheBytes: 300, chainsSize: 0 });

    // Teto de quantidade expulsa os mais antigos.
    __test.cacheSet("follow d", res("d".repeat(50)), 60_000, t0 + 17_000, { maxEntries: 1 });
    expect(__test.stats()).toEqual({ cacheSize: 1, cacheBytes: 100, chainsSize: 0 });
  });

  it("solta a fila do host em chains quando termina com sucesso ou erro", async () => {
    const ok = await __test.schedule("a.exemplo.com", async () => "ok");
    expect(ok).toBe("ok");
    await Promise.resolve();
    expect(__test.stats().chainsSize).toBe(0);

    await expect(
      __test.schedule("b.exemplo.com", async () => {
        throw new Error("falhou");
      }),
    ).rejects.toThrow("falhou");
    await Promise.resolve();
    expect(__test.stats().chainsSize).toBe(0);
  });
});
