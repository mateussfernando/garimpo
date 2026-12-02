import { describe, expect, it } from "vitest";
import { anchors, decodeEntities, jsonLd, ldProduct, meta, nextData, stripTags } from "./html";

describe("html: utilitários de extração", () => {
  it("decodifica entidades nomeadas, decimais e hexadecimais e remove scripts/estilos", () => {
    expect(decodeEntities("R$&nbsp;100 &amp; &#8220;ok&#x21;")).toBe('R$ 100 & “ok!');
    expect(stripTags("<style>.a{}</style><script>alert(1)</script><p>Olá<br/>mundo &amp; cia</p>")).toBe("Olá\nmundo & cia");
  });

  it("lê metatags nas duas ordens de atributos", () => {
    expect(meta(`<meta property="og:title" content="Mouse &amp; Cia">`, "og:title")).toBe("Mouse & Cia");
    expect(meta(`<meta content="Desc" name="description">`, "description")).toBe("Desc");
    expect(meta(`<meta name="other" content="x">`, "og:title")).toBeNull();
  });

  it("lê JSON-LD com @graph, ignora blocos quebrados e lê __NEXT_DATA__", () => {
    const html = `
      <script type="application/ld+json">{ quebrado</script>
      <script type="application/ld+json">{"@graph":[{"@type":"Organization","name":"Loja"},{"@type":"Product","name":"SSD 1TB","image":{"url":"https://img/ssd.jpg"},"offers":{"lowPrice":"399,90","availability":"InStock","seller":{"name":"KaBuM"}}}]}</script>
      <script id="__NEXT_DATA__">{"props":{"ok":true}}</script>`;
    expect(jsonLd(html)).toHaveLength(2);
    expect(ldProduct(html)).toEqual({
      name: "SSD 1TB",
      image: "https://img/ssd.jpg",
      priceCents: 39_990,
      availability: "InStock",
      seller: "KaBuM",
    });
    expect(nextData(html)).toEqual({ props: { ok: true } });
    expect(nextData(`<script id="__NEXT_DATA__">{bad}</script>`)).toBeNull();
  });

  it("resolve anchors respeitando <base href> e usa alt quando não há texto", () => {
    const html = `
      <base href="https://loja.example/cat/">
      <a href="prod-1"><img alt="Teclado Mecânico"></a>
      <a href="/abs/2">Monitor 27</a>
      <a href="#topo">Topo</a>`;
    expect(anchors(html, "https://loja.example/x")).toEqual([
      { href: "https://loja.example/cat/prod-1", text: "Teclado Mecânico" },
      { href: "https://loja.example/abs/2", text: "Monitor 27" },
    ]);
  });
});
