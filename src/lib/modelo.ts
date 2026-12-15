// Fase 3, nível 2 (02/12): o código do modelo do fabricante no título ("SE2726HG", "50QD6SF", "83MMS00200"), que
// identifica o mesmo produto em lojas diferentes. Puro, sem banco e sem rede (testável). Conservador: na dúvida, null, e a
// oferta fica só com o nível 1 (o mesmo anúncio da loja). Antes de valer na nota, o acerto é medido com
// `pnpm modelos:medir` contra os anúncios já conhecidos.
//
// O que NÃO conta como código do produto:
// - peça de dentro dele (processador, placa de vídeo, chipset, memória): "i5-13420H" num notebook não é o notebook;
// - termo técnico e medida: HDR10, WiFi6, PCIe4, 1920x1080, 240Hz, 16GB, 998ml;
// - título de acessório, kit ou usado: em "Capa para Galaxy S24 SM-S928B", o código é do celular, não da capa.

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * Título de acessório, kit, combo ("Placa-mãe X + Processador Y"), refil ou usado: o código que aparece nele é de outro
 * produto, ou o produto é outro.
 */
const NAO_E_O_PRODUTO =
  /\b(capa|capinha|pelicula|case para|suporte para|compativel|para (iphone|galaxy|samsung|xiaomi|redmi|motorola|moto|ps5|ps4|xbox|switch|notebook|macbook)|usad[oa]|seminov[oa]|recondicionad[oa]|vitrine|open box|refurbished|kit|combo|refil)\b|\+\s*(processador|placa|memoria|cooler|water|fonte|ssd|hd|jogo|controle|headset|fone|mouse|teclado|monitor|gabinete)\b/i;

/** Palavras que anunciam uma peça de dentro do produto: o código logo depois é da peça. */
const PECA_ANTES = /^(CORE|RYZEN|I[3579]|RTX|GTX|RX|RADEON|GEFORCE|ARC|SNAPDRAGON|HELIO|DIMENSITY|EXYNOS|TENSOR|ULTRA|CELERON|PENTIUM|ATHLON|XEON|THREADRIPPER|INTEL|AMD|NVIDIA|PROCESSADOR|SENSOR|CHIP|CHIPSET|PAINEL)$/;

/** Formatos de peça de dentro do produto, já sem hífen. */
const PECA = [
  /^I[3579]\d{4,5}[A-Z]{0,3}$/, // Intel Core i5-13420H
  /^(RTX|GTX|RX)\d{3,4}/, // placa de vídeo colada: RTX5070
  // Chipset e placa-mãe com nome de chipset (A520, B650E, B550M-A, B760M-AYW): o mesmo nome em várias marcas e em versões
  // diferentes (DDR4 × DDR5, "II" × "WiFi"), achado na amostra de 02/12. Placa-mãe fica só com o nível 1.
  /^[ABHXZ]\d{3}/,
  /^(LP)?G?DDR\d[A-Z]?/, // memória
  /^LGA\d{3,4}$/, // soquete
  /^(PAW|PMW)\d{4}/, // sensor de mouse (o mesmo PAW3311 está em vários mouses diferentes)
];

/** Termos técnicos com letras e números que aparecem em muitos produtos diferentes. */
const TERMO = /^(HDR\d+|HDR10PLUS|WIFI\d[A-Z]?|BT\d{2,3}|BLUETOOTH\d+|USB\d{1,3}[A-Z]?|PCIE\d{1,2}|GEN\d|H26[45]|X26[45]|IPX?\d{1,2}|MP\d|A2DP|QI\d|5GHZ|CAT\d[A-Z]?|RJ\d{2}|TYPEC\d*|(AX|AC|BE)\d{3,5}|\dRX\d{1,2})$/;

/** Medidas: 16GB, 1TB, 240Hz, 65W, 998ML, 50POL, 1920X1080, 1080P, 3200MHZ, 12000BTU, 48MP, 256BIT, 13000PA... */
const MEDIDA = /^(\d+(GB|TB|MB|KB|HZ|KHZ|MHZ|GHZ|W|KW|MM|CM|M|ML|L|LT|KG|G|MG|V|MAH|WH|POL|PCS|UN|BTU|RPM|MP|CV|K|P|X|FPS|DPI|DB|NM|LM|BITS?|PA|NITS|LBF|PSI|BAR)|\d+X\d+[A-Z]*|\d+[.,]\d+[A-Z]*)$/;

/** Medida, termo técnico ou peça de dentro do produto (maiúsculas, sem hífen): não diz qual é o produto. */
export const naoEhModelo = (c: string) => MEDIDA.test(c) || TERMO.test(c) || PECA.some((re) => re.test(c));

/** O pedaço não diz o modelo: medida, termo técnico ou só letras. */
const vazio = (p: string) => {
  const c = p.replace(/[-.]/g, "");
  return !/\d/.test(c) || MEDIDA.test(c) || TERMO.test(c);
};

export type Modelo = { codigo: string; marca: string | null };

/** Marcas conhecidas, para conferir que o mesmo código não está em marcas diferentes (conflito = não junta). */
const MARCAS = [
  "SAMSUNG", "LG", "SONY", "PHILIPS", "PHILCO", "TCL", "HISENSE", "AOC", "DELL", "LENOVO", "ASUS", "ACER", "HP", "APPLE",
  "XIAOMI", "MOTOROLA", "MULTILASER", "POSITIVO", "GIGABYTE", "MSI", "ASROCK", "ZOTAC", "GALAX", "PNY", "PCYES", "KINGSTON",
  "SANDISK", "SEAGATE", "CRUCIAL", "CORSAIR", "ADATA", "XPG", "WD", "WESTERN DIGITAL", "LOGITECH", "HYPERX", "REDRAGON",
  "RAZER", "JBL", "EDIFIER", "ELECTROLUX", "BRASTEMP", "CONSUL", "MIDEA", "BRITANIA", "MONDIAL", "ARNO", "OSTER", "WAP",
  "PANASONIC", "TOSHIBA", "INTELBRAS", "TP-LINK", "TPLINK", "MERCUSYS", "D-LINK", "EPSON", "CANON", "BROTHER", "NINTENDO",
  "MICROSOFT", "HUAWEI", "REALME", "HONOR", "ONEPLUS", "AMAZFIT", "HAYLOU", "QCY", "ANKER", "BASEUS", "UGREEN",
  "SUPERFRAME", "RISE MODE", "MANCER", "MACHENIKE", "HUSKY", "COOLER MASTER", "DEEPCOOL", "LIAN LI", "NZXT", "THERMALTAKE",
];
// Fora da lista de propósito: "Google" ("Google TV" é o sistema da TV, não a marca) e "Roku".

/** Marcas do mesmo grupo: não é conflito. */
const MESMA_MARCA: Record<string, string> = { MERCUSYS: "TPLINK", XPG: "ADATA", WESTERNDIGITAL: "WD", SANDISK: "WD" };

/** A marca que aparece primeiro no título. */
function marcaDe(t: string): string | null {
  let melhor: { m: string; i: number } | null = null;
  for (const m of MARCAS) {
    const achou = new RegExp(`(^|[^A-Z0-9])${m.replace(/[-+ ]/g, "[- ]?")}([^A-Z0-9]|$)`).exec(t);
    if (achou && (!melhor || achou.index < melhor.i)) melhor = { m, i: achou.index };
  }
  if (!melhor) return null;
  const nome = melhor.m.replace(/[- ]/g, "");
  return MESMA_MARCA[nome] ?? nome;
}

/** O código do modelo do fabricante no título, ou null quando não há um em que dê para confiar. */
export function codigoDoModelo(titulo: string): Modelo | null {
  const t = semAcento(titulo).toUpperCase();
  if (NAO_E_O_PRODUTO.test(semAcento(titulo))) return null;
  const pedacos = t.split(/[^A-Z0-9\-/.]+/).filter(Boolean);
  let melhor: string | null = null;
  pedacos.forEach((bruto, i) => {
    // "SNV3S/1000G" e "50U7066/78G" são um código só; "1080p/30fps" e "Preto/Branco" não dizem modelo nenhum.
    if (bruto.includes("/") && bruto.split("/").every(vazio)) return;
    const c = bruto.replace(/[-/.]/g, "");
    if (c.length < 5 || c.length > 20) return;
    const letras = c.replace(/[^A-Z]/g, "").length;
    const digitos = c.replace(/[^0-9]/g, "").length;
    if (letras < 2 || digitos < 2) return;
    if (naoEhModelo(c) || MEDIDA.test(bruto.replace(/-/g, ""))) return;
    // A palavra logo antes (ou duas antes: "Ryzen 7 5700X3D") anuncia uma peça de dentro do produto.
    const antes = [pedacos[i - 1], pedacos[i - 2]].filter(Boolean).map((p) => p!.replace(/[-/.]/g, ""));
    if (antes.some((p) => PECA_ANTES.test(p))) return;
    if (!melhor || c.length > melhor.length) melhor = c;
  });
  return melhor ? { codigo: melhor, marca: marcaDe(t) } : null;
}

/** Os números que mudam o produto: capacidade (GB), tamanho de tela (polegadas), volume (ml) e peso (g). */
export type Especificacoes = { gb: number[]; polegadas: number[]; ml: number[]; g: number[] };

const num = (s: string) => Number(s.replace(",", "."));

export function especificacoes(titulo: string): Especificacoes {
  const t = semAcento(titulo).toLowerCase();
  const todos = (re: RegExp, f: (m: RegExpExecArray) => number) => [...new Set([...t.matchAll(re)].map((m) => Math.round(f(m))))].sort((a, b) => a - b);
  return {
    gb: todos(/(\d+(?:[.,]\d+)?)\s?(tb|gb)\b/g, (m) => num(m[1]) * (m[2] === "tb" ? 1000 : 1)),
    polegadas: todos(/(\d{2}(?:[.,]\d)?)\s?(?:"|''|”|pol\b|pol\.|polegadas)/g, (m) => num(m[1]) * 10),
    ml: todos(/(\d+(?:[.,]\d+)?)\s?(ml|l|litros?)\b/g, (m) => num(m[1]) * (m[2] === "ml" ? 1 : 1000)),
    g: todos(/(\d+(?:[.,]\d+)?)\s?(kg|g)\b/g, (m) => num(m[1]) * (m[2] === "kg" ? 1000 : 1)),
  };
}

/**
 * Dois títulos podem ser o mesmo produto pelos números? Em cada medida que os dois dizem, um conjunto tem de estar dentro
 * do outro ("8GB 256GB" e "256GB" sim; "8GB 256GB" e "8GB 512GB" não). Medida que só um diz não impede.
 */
export function especificacoesBatem(a: Especificacoes, b: Especificacoes): boolean {
  const dentro = (x: number[], y: number[]) => x.every((v) => y.includes(v));
  return (Object.keys(a) as (keyof Especificacoes)[]).every((k) => !a[k].length || !b[k].length || dentro(a[k], b[k]) || dentro(b[k], a[k]));
}

// ---------------------------------------------------------------------------------------------------------------------
// A referência do mesmo modelo em outras lojas (nível 2 ligado na IA e no Detalhe, 02/12), com as 5 travas combinadas:
// 1. grupo sem conflito de marca, e só os anúncios cujos números (GB, polegadas, ml, g) batem com os da oferta;
// 2. pelo menos 2 preços conferidos na loja (price_points), de outros anúncios (o da própria oferta é o nível 1);
// 3. cartão comparado com cartão e Pix com Pix: as duas séries vão separadas;
// 4. preço plausível: a referência é ignorada se a oferta estiver a menos da metade ou a mais de 1,5 vez dela;
// 5. a origem fica dita ("mesmo modelo em outra loja"), com uma oferta de exemplo para a IA notar se é outro produto.

/** Um preço conferido na loja (price_points) de um anúncio que tem ofertas com o mesmo código. */
export type PontoDoModelo = { productId: number; loja: string; cartaoCents: number | null; pixCents: number | null };
/** Uma oferta com o mesmo código, para conferir marca e números contra a oferta aberta. */
export type OfertaDoModelo = { productId: number | null; loja: string | null; titulo: string };

export type SerieModelo = { menorCents: number; medianaCents: number; menorLoja: string };
export type ReferenciaModelo = {
  codigo: string;
  /** Lojas (slugs) dos preços usados. */
  lojas: string[];
  /** Quantos preços conferidos entraram. */
  pontos: number;
  cartao: SerieModelo | null;
  pix: SerieModelo | null;
  /** Uma oferta do grupo, para quem lê notar se é outra versão (kit, capacidade, brinde). */
  exemplo: { loja: string; titulo: string } | null;
};

export const PLAUSIVEL = { abaixo: 0.5, acima: 1.5 };
export const MIN_PONTOS_MODELO = 2;

const CARTAO = new Set(["parcelado", "cartao", "loja"]);

function serie(pts: { cents: number; loja: string }[]): SerieModelo | null {
  if (!pts.length) return null;
  const s = [...pts].sort((a, b) => a.cents - b.cents);
  const m = s.length >> 1;
  const mediana = s.length % 2 ? s[m].cents : Math.round((s[m - 1].cents + s[m].cents) / 2);
  return { menorCents: s[0].cents, medianaCents: mediana, menorLoja: s[0].loja };
}

/**
 * A referência do mesmo modelo para uma oferta, ou null quando alguma trava não deixa. `base` é o price_basis da oferta:
 * cartão ("parcelado", "cartao", "loja"), Pix ("avista") ou não dito ("unico"/null), que vale contra qualquer uma das duas.
 */
export function referenciaDoModelo(
  oferta: { codigo: string; titulo: string; productId: number | null; precoCents: number | null; base: string | null },
  grupo: OfertaDoModelo[],
  pontos: PontoDoModelo[],
): ReferenciaModelo | null {
  if (!oferta.precoCents || oferta.precoCents <= 0) return null;
  // Trava 1: marca. Todas as marcas que aparecem (na oferta e no grupo) têm de ser uma só.
  const marcas = new Set([oferta.titulo, ...grupo.map((g) => g.titulo)].map((t) => codigoDoModelo(t)?.marca).filter((m): m is string => !!m));
  if (marcas.size > 1) return null;
  // Trava 1: números. Um anúncio com qualquer oferta cujos números não batem com os da oferta aberta fica de fora.
  const esp = especificacoes(oferta.titulo);
  const fora = new Set<number>();
  const dentro = new Set<number>();
  for (const g of grupo) {
    if (g.productId == null || g.productId === oferta.productId) continue;
    (especificacoesBatem(esp, especificacoes(g.titulo)) ? dentro : fora).add(g.productId);
  }
  const usados = pontos.filter((p) => dentro.has(p.productId) && !fora.has(p.productId) && p.productId !== oferta.productId);
  // Trava 2: pelo menos 2 preços conferidos de outros anúncios.
  if (usados.length < MIN_PONTOS_MODELO) return null;
  // Trava 3: cartão com cartão, Pix com Pix.
  const cartao = serie(usados.filter((p) => p.cartaoCents != null).map((p) => ({ cents: p.cartaoCents!, loja: p.loja })));
  const pix = serie(usados.filter((p) => p.pixCents != null).map((p) => ({ cents: p.pixCents!, loja: p.loja })));
  // Trava 4: preço plausível contra a série da mesma forma de pagamento (ou qualquer uma, se o post não disse).
  const perto = (s: SerieModelo | null) => !!s && oferta.precoCents! >= s.medianaCents * PLAUSIVEL.abaixo && oferta.precoCents! <= s.medianaCents * PLAUSIVEL.acima;
  const base = oferta.base ?? "unico";
  const plausivel = CARTAO.has(base) ? perto(cartao ?? pix) : base === "avista" ? perto(pix ?? cartao) : perto(cartao) || perto(pix);
  if (!plausivel) return null;
  // Trava 5: a origem e um exemplo do grupo, de um anúncio cujos preços entraram (não de um que só tem o código).
  const comPreco = new Set(usados.map((p) => p.productId));
  const ex = grupo.find((g) => g.productId != null && comPreco.has(g.productId));
  return {
    codigo: oferta.codigo,
    lojas: [...new Set(usados.map((p) => p.loja))],
    pontos: usados.length,
    cartao,
    pix,
    exemplo: ex ? { loja: ex.loja ?? "?", titulo: ex.titulo.replace(/\s+/g, " ").slice(0, 120) } : null,
  };
}
