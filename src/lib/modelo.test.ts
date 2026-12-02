import { describe, expect, it } from "vitest";
import { codigoDoModelo, especificacoes, especificacoesBatem, referenciaDoModelo, type OfertaDoModelo, type PontoDoModelo } from "./modelo";

const cod = (t: string) => codigoDoModelo(t)?.codigo ?? null;

describe("código do modelo no título (Fase 3, nível 2)", () => {
  it("acha o código do fabricante, mesmo com hífen, barra ou minúsculas", () => {
    expect(cod('Monitor Dell 27", Full Hd (1920 x 1080), 240 Hz, Ips, Se2726hg | 1000:1 de contraste')).toBe("SE2726HG");
    expect(cod("Smart Tv Hisense 4k 50 Polegadas 50qd6sf Hi-qled")).toBe("50QD6SF");
    expect(cod("SSD Kingston NV3 1TB M.2 2280 NVMe SNV3S/1000G")).toBe("SNV3S1000G");
    expect(cod("Smart TV Samsung 50 Polegadas Crystal UHD 4K UN50DU7700GXZD")).toBe("UN50DU7700GXZD");
    expect(cod("Air Fryer Mondial 4L Family AFN-40-BI Preta")).toBe("AFN40BI");
  });

  it("num notebook, o código do notebook vence o do processador", () => {
    expect(cod("Notebook Lenovo IdeaPad Slim 3 Intel Core i5-13420H 8GB 512GB SSD 15.3 - 83MMS00200")).toBe("83MMS00200");
    expect(cod("Notebook Lenovo IdeaPad Slim 3i 15.3\" - Intel Core i5-13420H, 8Gb Ram, 512Gb SSD")).toBeNull();
  });

  it("guarda a marca, para notar o mesmo código em marcas diferentes", () => {
    expect(codigoDoModelo("Monitor Dell 27 SE2726HG")).toEqual({ codigo: "SE2726HG", marca: "DELL" });
    expect(codigoDoModelo("Monitor gamer 24G50F 144Hz")?.marca).toBeNull();
  });

  it("peça de dentro, termo técnico e medida não são o código do produto", () => {
    expect(cod("Processador AMD Ryzen 7 5700X3D, 3.0GHz, Cache 100MB, AM4")).toBeNull();
    expect(cod("Placa de Vídeo MSI RTX 5070 Ti GAMING TRIO OC 16GB GDDR7")).toBeNull();
    expect(cod("Placa Mãe Gigabyte A520M K V2, AMD AM4, mATX, DDR4")).toBeNull();
    expect(cod("Smart TV TCL 75 Polegadas QLED 4K P7L WiFi Bluetooth Google TV HDR10+")).toBeNull();
    expect(cod("Monitor 27 1920x1080 240Hz 1ms")).toBeNull();
    expect(cod("Vodka Smirnoff 998ml")).toBeNull();
  });

  it("o que a medição de 02/12 pegou: largura de memória, HDR400, sucção, resolução/fps, rede e placa-mãe por chipset", () => {
    expect(cod("Placa de Vídeo Husky Alpha RX 580, 8GB, GDDR5, 256-Bit, HDMI")).toBeNull();
    expect(cod("Monitor Gamer AOC AGON 25\" 310Hz 0.3ms HDR400 IPS")).toBeNull();
    expect(cod("Robô Aspirador Kabum Smart 13000Pa Preto 127v")).toBeNull();
    expect(cod("Webcam Full HD Logitech C920s 1080p/30fps com Microfone")).toBe("C920S");
    expect(cod("Roteador TP-Link Archer AX55 AX3000 Wi-Fi 6")).toBeNull();
    expect(cod("Placa-mãe Msi B550m-a Pro Am4 Micro-atx Ddr4")).toBeNull();
    expect(cod("Mouse Gamer Sem Fio Attack Shark X11 Sensor PAW3311 Base Magnética")).toBeNull();
    expect(cod("Placa De Video Zotac Rtx 5060 8GB Twin Edge Gddr7 128Bits")).toBeNull();
  });

  it("a marca é a que aparece primeiro; Google TV não é a marca; marcas do mesmo grupo não brigam", () => {
    expect(codigoDoModelo("Smart TV TCL 75 Polegadas QLED 4K 75P7L Google TV")?.marca).toBe("TCL");
    expect(codigoDoModelo("Mercusys MC510 Câmera de Segurança Wi-Fi 2K")?.marca).toBe("TPLINK");
  });

  it("acessório, kit, refil e usado ficam de fora: o código seria de outro produto", () => {
    expect(cod("Capa para Galaxy S24 Ultra SM-S928B Transparente")).toBeNull();
    expect(cod("Kit X99 Soyo BSF 2.0 + Xeon 2682 V4 + 8GB DDR4")).toBeNull();
    expect(cod("Monitor Dell SE2726HG usado")).toBeNull();
    // Da amostra de 02/12: combo com "+" e placa-mãe com nome de chipset (versões DDR4 e DDR5 com o mesmo nome).
    expect(cod("Placa-Mãe ASUS TUF GAMING A520M-PLUS II + Processador AMD Ryzen 5 5500F + Air Cooler")).toBeNull();
    expect(cod("Placa-Mãe ASUS B760M-AYW WIFI D4 II por R$754,00")).toBeNull();
    expect(cod("Placa-Mãe MSI B850M GAMING PLUS WIFI6E, AMD, AM5 - B850MGPWIFI6E")).toBeNull();
  });
});

describe("os números que mudam o produto", () => {
  it("lê capacidade, polegadas, volume e peso", () => {
    expect(especificacoes('Notebook 8GB RAM 512GB SSD 15.6" 1TB')).toMatchObject({ gb: [8, 512, 1000], polegadas: [156] });
    expect(especificacoes("Vodka Smirnoff 1,75L").ml).toEqual([1750]);
    expect(especificacoes("Whey 900g").g).toEqual([900]);
  });

  it("junta só quando os números batem", () => {
    const e = especificacoes;
    expect(especificacoesBatem(e("SSD 1TB"), e("SSD 2TB"))).toBe(false);
    expect(especificacoesBatem(e('Smart TV 50"'), e("Smart TV 55 polegadas"))).toBe(false);
    expect(especificacoesBatem(e("Vodka 998ml"), e("Vodka 1,75L"))).toBe(false);
    expect(especificacoesBatem(e("Notebook 8GB 256GB"), e("Notebook 8GB 512GB"))).toBe(false);
    expect(especificacoesBatem(e("Notebook 8GB 256GB"), e("Notebook 256GB"))).toBe(true);
    expect(especificacoesBatem(e("Monitor Dell SE2726HG"), e('Monitor Dell 27" SE2726HG'))).toBe(true);
  });
});

describe("referência do mesmo modelo em outras lojas (as 5 travas)", () => {
  const oferta = { codigo: "SE2726HG", titulo: 'Monitor Dell 27" SE2726HG', productId: 1, precoCents: 109900, base: "loja" };
  const grupo: OfertaDoModelo[] = [
    { productId: 1, loja: "amazon", titulo: "Monitor Dell 27 SE2726HG 240Hz" },
    { productId: 2, loja: "kabum", titulo: "Monitor Gamer Dell SE2726HG 27 polegadas" },
    { productId: 3, loja: "pichau", titulo: "Monitor Dell SE2726HG" },
  ];
  const pontos: PontoDoModelo[] = [
    { productId: 1, loja: "amazon", cartaoCents: 99900, pixCents: 94900 }, // o próprio anúncio: é o nível 1, não entra
    { productId: 2, loja: "kabum", cartaoCents: 119900, pixCents: 101900 },
    { productId: 2, loja: "kabum", cartaoCents: 114900, pixCents: 97600 },
    { productId: 3, loja: "pichau", cartaoCents: 124900, pixCents: null },
  ];

  it("junta os preços conferidos dos outros anúncios, cartão e Pix separados, com a origem e um exemplo", () => {
    const r = referenciaDoModelo(oferta, grupo, pontos)!;
    expect(r).toMatchObject({ codigo: "SE2726HG", pontos: 3, lojas: ["kabum", "pichau"] });
    expect(r.cartao).toEqual({ menorCents: 114900, medianaCents: 119900, menorLoja: "kabum" });
    expect(r.pix).toEqual({ menorCents: 97600, medianaCents: 99750, menorLoja: "kabum" });
    expect(r.exemplo).toEqual({ loja: "kabum", titulo: "Monitor Gamer Dell SE2726HG 27 polegadas" });
  });

  it("trava 1: marca diferente no grupo derruba a referência; números diferentes tiram só aquele anúncio", () => {
    expect(referenciaDoModelo(oferta, [...grupo, { productId: 9, loja: "shopee", titulo: "Monitor AOC SE2726HG" }], pontos)).toBeNull();
    const tela50 = { ...oferta, titulo: 'Smart TV 50" X55ABC', codigo: "X55ABC" };
    const tvs: OfertaDoModelo[] = [
      { productId: 2, loja: "kabum", titulo: 'Smart TV 55" X55ABC' },
      { productId: 3, loja: "pichau", titulo: 'Smart TV 50" X55ABC' },
    ];
    const pts: PontoDoModelo[] = [
      { productId: 2, loja: "kabum", cartaoCents: 150000, pixCents: null },
      { productId: 3, loja: "pichau", cartaoCents: 110000, pixCents: null },
      { productId: 3, loja: "pichau", cartaoCents: 108000, pixCents: null },
    ];
    expect(referenciaDoModelo(tela50, tvs, pts)?.lojas).toEqual(["pichau"]);
  });

  it("trava 2: menos de 2 preços conferidos de outros anúncios não vale", () => {
    expect(referenciaDoModelo(oferta, grupo, pontos.filter((p) => p.productId !== 2))).toBeNull();
  });

  it("trava 4: preço longe demais (menos da metade ou mais de 1,5 vez) é provável outro produto", () => {
    expect(referenciaDoModelo({ ...oferta, precoCents: 49900 }, grupo, pontos)).toBeNull();
    expect(referenciaDoModelo({ ...oferta, precoCents: 189900 }, grupo, pontos)).toBeNull();
    expect(referenciaDoModelo({ ...oferta, precoCents: 69900 }, grupo, pontos)).not.toBeNull();
  });

  it("trava 3: Pix contra Pix; preço sem forma dita vale contra qualquer uma das duas", () => {
    // Mediana do Pix R$ 997,50: no Pix, R$ 450 fica abaixo da metade (R$ 498,75) e não serve; R$ 560 serve.
    expect(referenciaDoModelo({ ...oferta, precoCents: 45000, base: "avista" }, grupo, pontos)).toBeNull();
    expect(referenciaDoModelo({ ...oferta, precoCents: 56000, base: "avista" }, grupo, pontos)).not.toBeNull();
    // No cartão, R$ 560 fica abaixo da metade da mediana do cartão (R$ 599,50) e não serve.
    expect(referenciaDoModelo({ ...oferta, precoCents: 56000, base: "parcelado" }, grupo, pontos)).toBeNull();
    // Sem forma dita, vale contra qualquer uma: R$ 560 serve pelo Pix; R$ 450 não serve por nenhuma.
    expect(referenciaDoModelo({ ...oferta, precoCents: 56000, base: "unico" }, grupo, pontos)).not.toBeNull();
    expect(referenciaDoModelo({ ...oferta, precoCents: 45000, base: "unico" }, grupo, pontos)).toBeNull();
  });
});
