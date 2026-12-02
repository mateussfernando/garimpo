import { describe, expect, it } from "vitest";
import { amazonImage, readGeneric } from "./verify";

const baseOffer = {
  priceCardCents: 100_000,
  installments: null,
  installmentCents: null,
  interest: null,
  freeShipping: null,
  shippingCents: null,
};

describe("verify: readGeneric", () => {
  it("não marca achouPreco quando a página (ex.: SPA em JS) não mostra preço", () => {
    const html = `<html><head><meta property="og:title" content="Mouse Gamer"><meta property="og:image" content="https://cdn.example/m.jpg"></head><body>Carregando...</body></html>`;
    const v = readGeneric(html, baseOffer);
    expect(v.achouPreco).toBe(false);
    expect(v.priceCard).toBe(100_000);
    expect(v.title).toBe("Mouse Gamer");
    expect(v.image).toBe("https://cdn.example/m.jpg");
  });

  it("lê preço do JSON-LD, parcelas no texto, Pix plausível e estoque", () => {
    const html = `
      <html>
        <head>
          <script type="application/ld+json">
            {"@type":"Product","name":"Monitor 27","image":"https://cdn.example/mon.jpg","offers":{"@type":"Offer","price":"1099.90","availability":"https://schema.org/InStock"}}
          </script>
        </head>
        <body>
          <div>R$ 989,90 no Pix</div>
          <div>ou 10x de R$ 110,00 sem juros</div>
          <div>Frete grátis</div>
        </body>
      </html>`;
    const v = readGeneric(html, { ...baseOffer, priceCardCents: 110_000 });
    expect(v.achouPreco).toBe(true);
    expect(v.priceCard).toBe(110_000);
    expect(v.installments).toBe(10);
    expect(v.installmentCents).toBe(11_000);
    expect(v.interest).toBe(false);
    expect(v.cashCents).toBe(98_990);
    expect(v.freeShipping).toBe(true);
    expect(v.available).toBe(true);
  });

  it("ignora frete grátis condicional e Pix fora da faixa plausível", () => {
    const html = `
      <html>
        <head>
          <script type="application/ld+json">
            {"@type":"Product","name":"Teclado","offers":{"@type":"Offer","price":"500.00","availability":"https://schema.org/OutOfStock"}}
          </script>
        </head>
        <body>
          <div>R$ 100,00 no Pix</div>
          <div>Frete grátis acima de R$ 199</div>
        </body>
      </html>`;
    const v = readGeneric(html, { ...baseOffer, priceCardCents: 50_000 });
    expect(v.achouPreco).toBe(true);
    expect(v.priceCard).toBe(50_000);
    // R$ 100 está mais de 40% abaixo de R$ 500: provável banner/outro produto, descartado.
    expect(v.cashCents).toBeNull();
    // "Frete grátis acima de R$ 199" é condicional: não marca frete grátis.
    expect(v.freeShipping).toBeNull();
    expect(v.available).toBe(false);
  });

  it("ignora parcela implausível de produto relacionado e usa o JSON-LD", () => {
    const html = `
      <html>
        <head>
          <script type="application/ld+json">
            {"@type":"Product","name":"Notebook","offers":{"@type":"Offer","price":"3500.00"}}
          </script>
        </head>
        <body>
          <div>Acessório relacionado: 3x de R$ 19,90 sem juros</div>
        </body>
      </html>`;
    const v = readGeneric(html, { ...baseOffer, priceCardCents: 350_000 });
    expect(v.achouPreco).toBe(true);
    expect(v.priceCard).toBe(350_000);
    expect(v.installments).toBeNull();
  });
});

describe("verify: amazonImage", () => {
  it("extrai a foto de data-old-hires ou hiRes da Amazon", () => {
    expect(amazonImage(`<img data-old-hires="https://m.media-amazon.com/images/I/abc.jpg">`)).toBe("https://m.media-amazon.com/images/I/abc.jpg");
    expect(amazonImage(`{"hiRes":"https://m.media-amazon.com/images/I/xyz.png"}`)).toBe("https://m.media-amazon.com/images/I/xyz.png");
    expect(amazonImage(`<html>sem foto</html>`)).toBeNull();
  });
});
