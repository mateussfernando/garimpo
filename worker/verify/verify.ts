import { STORES, anuncioDaLoja, cleanUrl, decodeTrackingUrl, ehListaDeAfiliado, isShortener, linkDaLojaNaPagina, productIdFor, storeForUrl } from "@/config/stores";
import type { Offer } from "@/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { jsonOrNull, type OfferExtra } from "@/lib/db/types";
import { ldProduct, meta, stripTags } from "../http/html";
import { ColetaPausadaError, PausedError, RobotsError, isColetaPausada, politeFetch, unshorten } from "../http/polite";
import { parseOfferText } from "../parse/parser";
import { afterPriceChange, logEventParaDonos, notify, pendingOffers, scoreOffer } from "../pipeline";
import { adapterFor } from "./adapters";



/**
 * O texto da página pode trazer a parcela de OUTRO produto (itens relacionados). O total no cartão vindo do texto só vale
 * se for parecido com o preço de referência (JSON-LD ou o do post): entre 75% e 220% dele. Sem referência, vale.
 */
export function plausibleCardPrice(candidate: number | null, reference: number | null): boolean {
  if (candidate == null) return false;
  if (!reference) return true;
  return candidate >= reference * 0.75 && candidate <= reference * 2.2;
}

type Verified = {
  title: string | null;
  image: string | null;
  priceCard: number | null;
  installments: number | null;
  installmentCents: number | null;
  interest: boolean | null;
  cashCents: number | null;
  listCents: number | null;
  freeShipping: boolean | null;
  shippingCents: number | null;
  available: boolean | null;
  coupon: string | null;
  extra: OfferExtra | null;
  /** A página mostrou um preço (JSON-LD ou parcelas no texto). Sem isso, o preço é o do post e nada foi conferido. */
  achouPreco: boolean;
};

/** Caminho genérico, para loja sem leitor próprio: JSON-LD, metatags e o texto da página. */
export function readGeneric(html: string, o: Pick<Offer, "priceCardCents" | "installments" | "installmentCents" | "interest" | "freeShipping" | "shippingCents">): Verified {
  const ld = ldProduct(html);
  const text = stripTags(html);
  // Parcelas e frete costumam estar no texto da página, não no JSON-LD.
  const instLine = text.match(/[^\n]{0,60}\d{1,2}\s?x\s?(de\s)?R\$\s?[\d.,]+[^\n]{0,40}/i)?.[0] ?? "";
  const shipLine = text.match(/[^\n]{0,40}frete[^\n]{0,60}/i)?.[0] ?? "";
  // "Frete grátis acima de R$ 199" ou "para Prime" é condição, não frete grátis.
  const shipIsConditional = /frete gr[áa]tis[^\n]{0,50}(acima|a partir|prime|consulte|selecionad|primeir)/i.test(shipLine);
  const fromPage = parseOfferText(instLine + "\n" + (shipIsConditional ? "" : shipLine));
  const ldPrice = ld?.priceCents ?? null;
  // Pix só quando a página diz "Pix" ou "à vista" junto de um preço (antes chutava que o JSON-LD menor era o Pix).
  const pixLine =
    text.match(/[^\n]{0,30}R\$\s?[\d.,]+[^\n]{0,6}(?:no|via|pelo|à|a)\s+(?:pix|vista)\b[^\n]{0,20}/i)?.[0] ??
    text.match(/[^\n]{0,20}(?:no pix|via pix|pix|à vista|a vista)\s*[:\-–]?\s*R\$\s?[\d.,]+[^\n]{0,10}/i)?.[0] ??
    "";
  const pixDaPagina = pixLine ? parseOfferText(pixLine).cashCents : null;

  let priceCard = o.priceCardCents;
  let installments = o.installments;
  let installmentCents = o.installmentCents;
  let interest = o.interest;
  let achouPreco = false;
  if (fromPage.installments && fromPage.installmentCents && plausibleCardPrice(fromPage.priceCardCents, ldPrice ?? o.priceCardCents)) {
    installments = fromPage.installments;
    installmentCents = fromPage.installmentCents;
    interest = fromPage.interest;
    priceCard = fromPage.priceCardCents;
    achouPreco = true;
  } else if (ldPrice && plausibleCardPrice(ldPrice, o.priceCardCents ?? ldPrice)) {
    priceCard = ldPrice;
    achouPreco = true;
  }
  const avail = ld?.availability ?? "";
  return {
    title: ld?.name ?? meta(html, "og:title"),
    image: ld?.image ?? meta(html, "og:image") ?? amazonImage(html),
    priceCard,
    installments,
    installmentCents,
    interest,
    // Pix lido no texto da página, e só se fizer sentido perto do preço principal (nem acima dele, nem 40% abaixo).
    cashCents: pixDaPagina != null && (priceCard == null || (pixDaPagina <= priceCard && pixDaPagina >= priceCard * 0.6)) ? pixDaPagina : null,
    listCents: null,
    freeShipping: fromPage.freeShipping ?? o.freeShipping,
    shippingCents: fromPage.shippingCents ?? o.shippingCents,
    available: /OutOfStock|SoldOut|Discontinued/i.test(avail) ? false : /InStock/i.test(avail) ? true : null,
    coupon: null,
    extra: null,
    achouPreco,
  };
}

/** A página da Amazon não traz og:image nem imagem no JSON-LD: a foto principal fica em data-old-hires ou "hiRes". */
export function amazonImage(html: string): string | null {
  const m =
    html.match(/data-old-hires=["'](https:\/\/[^"']+\.(?:jpg|jpeg|png|webp))["']/i) ??
    html.match(/"hiRes"\s*:\s*"(https:\/\/[^"]+)"/) ??
    html.match(/id=["']landingImage["'][^>]*\ssrc=["'](https:\/\/[^"']+)["']/i) ??
    html.match(/"large"\s*:\s*"(https:\/\/m\.media-amazon\.com[^"]+)"/);
  return m?.[1] ?? null;
}

export const NOT_PRODUCT = "o link não abre a página de um produto (promoção, busca, live ou erro da loja)";
/**
 * Link de lista do afiliado no Mercado Livre (mercadolivre.com.br/social/<afiliado>): abre a vitrine do grupo, não o
 * produto, e o robots.txt do Mercado Livre barra /social/. Na semana da Black Friday foram 9.864 ofertas assim (1 em 3);
 * o preço delas não tem como ser conferido, e as relâmpago (a Smirnoff a R$ 5, 27/11) acabam em minutos.
 */
export const LISTA_AFILIADO = "link de lista do afiliado (Mercado Livre): não abre o produto, o preço do post não foi conferido";

async function markNotVerified(o: Offer, note: string) {
  await prisma.offer.update({ where: { id: o.id }, data: { verifyStatus: "nao_verificado", verifyNote: note, verifiedAt: new Date() } });
  await notify({ type: "offer", id: o.id });
}

/**
 * Liga a oferta ao anúncio da loja assim que o link diz qual é (Fase 3, nível 1, 02/12), mesmo que a página não mostre o
 * preço depois (robots.txt, 403, loja que monta o preço em JavaScript). Antes, só a conferência que lia o preço ligava, e
 * 2.387 ofertas da semana com o ID no link ficavam sem produto. O preço da oferta continua o do post e não vira ponto do
 * histórico; o histórico de preços conferidos que o anúncio já tiver passa a valer para ela (nota e IA).
 */
async function ligarAoAnuncio(o: Offer, storeSlug: string, pid: string, url: string): Promise<void> {
  const prod = await prisma.product.upsert({
    where: { store_storeProductId: { store: storeSlug, storeProductId: pid } },
    create: { store: storeSlug, storeProductId: pid, canonicalUrl: url, title: o.title.slice(0, 300) },
    update: {},
    select: { id: true },
  });
  if (o.productId === prod.id) return;
  await prisma.offer.update({ where: { id: o.id }, data: { productId: prod.id } });
  // A nota pode ganhar o histórico do anúncio (o D).
  await scoreOffer(o.id).catch((err) => console.warn(`[conferência] nota da oferta ${o.id} não refeita:`, (err as Error).message.slice(0, 120)));
}

/** O mesmo, a partir de um link que não deu para abrir: só quando o próprio link já diz a loja e o anúncio. */
async function ligarPeloLink(o: Offer, url: string | null | undefined): Promise<void> {
  const a = anuncioDaLoja(url);
  if (a && !o.productId) await ligarAoAnuncio(o, a.store.slug, a.pid, cleanUrl(url!));
}

const inFlight = new Map<number, string>();

/**
 * O que o robots.txt de cada loja deixou abrir nas últimas 2 h. Se bloqueou 90% ou mais (com 5 ou mais tentativas),
 * as próximas ofertas da loja ficam "não verificadas" sem abrir nada; 1 em 20 ainda tenta, para notar se mudou.
 */
const robotsLog = new Map<string, { at: number; ok: boolean }[]>();
let robotsProbe = 0;
function noteRobots(slug: string, ok: boolean) {
  const now = Date.now();
  const list = (robotsLog.get(slug) ?? []).filter((x) => now - x.at < 2 * 60 * 60 * 1000);
  list.push({ at: now, ok });
  robotsLog.set(slug, list.slice(-200));
}
function robotsSkip(slug: string): boolean {
  const list = robotsLog.get(slug) ?? [];
  const blocked = list.filter((x) => !x.ok).length;
  if (blocked < 5 || blocked / list.length < 0.9) return false;
  return ++robotsProbe % 20 !== 0;
}

/**
 * Do link do post até o endereço da loja: segue encurtadores (um salto por vez, com a fila e o robots.txt de cada
 * site), lê a loja embutida em links de afiliado e acha o link dentro da página de sites de promoção. Para assim que
 * chega numa loja conhecida: abrir a página da loja é com a conferência.
 */
export async function seguirAteALoja(url: string, { soALoja = false } = {}): Promise<string> {
  const final = await unshorten(url, 5, {
    // soALoja: basta saber a loja (o encurtador da própria loja, como meli.la ou amzn.to, já diz qual é).
    pararEm: (u) => !!storeForUrl(u) && (soALoja || !isShortener(u)),
    decodificar: decodeTrackingUrl,
    linkNaPagina: linkDaLojaNaPagina,
  });
  return cleanUrl(final);
}

/** Abre a página da loja uma vez e confere preço no cartão e no Pix, parcelas, frete, estoque e foto. */
export async function verifyOffer(o: Offer): Promise<void> {
  if (inFlight.has(o.id)) return;
  inFlight.set(o.id, o.store ?? "?");
  try {
    await verifyInner(o);
  } finally {
    inFlight.delete(o.id);
  }
}

/** Via rápida das fontes ao vivo: confere já, sem esperar a fila. A fila por loja do politeFetch continua valendo. */
export async function verifyNow(offerId: number): Promise<void> {
  const o = await prisma.offer.findUnique({ where: { id: offerId } });
  if (o && o.verifyStatus === "pendente") await verifyOffer(o);
}

async function verifyInner(o: Offer) {
  const raw = await prisma.rawMessage.findUnique({ where: { id: o.rawMessageId } });
  const start0 = raw?.outboundUrl ?? o.url;
  const decoded = start0 ? decodeTrackingUrl(start0) : null;
  if (!decoded) return markNotVerified(o, "sem link da loja");
  // Link direto de loja conhecida: abre o endereço limpo. Os parâmetros de afiliado não mudam o produto,
  // e o robots.txt de várias lojas (Pichau, por exemplo) só permite o endereço sem parâmetros.
  const start = storeForUrl(decoded) && !isShortener(decoded) ? cleanUrl(decoded) : decoded;
  // Loja cujo robots.txt bloqueia quase toda página de produto: não gasta a fila abrindo o link curto à toa.
  const guess = storeForUrl(decoded) ?? (o.store ? STORES.find((s) => s.slug === o.store) ?? null : null);
  if (guess && robotsSkip(guess.slug)) {
    await ligarPeloLink(o, decoded);
    return markNotVerified(o, "o robots.txt da loja não permite (pulado sem abrir)");
  }
  try {
    const finalUrl = await seguirAteALoja(start);
    const store = storeForUrl(finalUrl);
    if (!store) {
      // Fora de config/stores.ts = suspeito: não abre a página.
      await prisma.offer.update({ where: { id: o.id }, data: { url: finalUrl } });
      return markNotVerified(o, "loja fora da lista (suspeito)");
    }
    const state = await prisma.storeState.findUnique({ where: { slug: store.slug } });
    if (state && !state.isActive) return markNotVerified(o, "loja pausada por você");
    // Só vira "produto" um link que é de um produto. Página de erro (AliExpress /error/404), moedas, live da Shopee,
    // promoção da Amazon ou a home davam um product_id único para ofertas sem nada a ver, e o preço lido dali
    // ia para o card como "conferido". Esses links nem são abertos: o preço continua o do post.
    const pid = productIdFor(store, finalUrl);
    if (!pid && ehListaDeAfiliado(finalUrl)) {
      await prisma.offer.update({ where: { id: o.id }, data: { url: finalUrl, store: store.slug } });
      return markNotVerified(o, LISTA_AFILIADO);
    }
    if (!pid) {
      await prisma.offer.update({ where: { id: o.id }, data: { url: finalUrl, store: store.slug } });
      return markNotVerified(o, NOT_PRODUCT);
    }
    // A loja já é conhecida: grava antes de abrir a página. Se a loja pedir pausa ou o robots.txt barrar, a oferta
    // fica com a loja certa (e na Vitrine principal), só "não conferida", em vez de voltar a ser "loja desconhecida".
    if (o.store !== store.slug || o.url !== finalUrl) await prisma.offer.update({ where: { id: o.id }, data: { url: finalUrl, store: store.slug } });
    // Com o ID no link, a oferta já fica ligada ao anúncio, mesmo que a página não mostre o preço (só loja com leitor de ID;
    // nas outras, o "ID" seria o caminho, e só vira produto depois que a página mostrar um preço).
    const anuncio = anuncioDaLoja(finalUrl);
    if (anuncio) await ligarAoAnuncio(o, anuncio.store.slug, anuncio.pid, finalUrl);
    const page = await politeFetch(finalUrl);
    if (page.status >= 400) return markNotVerified(o, `a loja respondeu ${page.status}`);

    // Leitor exato da loja, se existir e entender a página; senão, o caminho genérico.
    const exact = adapterFor(store.slug)?.(page.body, finalUrl) ?? null;
    const v: Verified = exact
      ? {
          title: exact.title,
          image: exact.imageUrl,
          priceCard: exact.cardCents,
          installments: exact.installments,
          installmentCents: exact.installmentCents,
          interest: exact.interest,
          cashCents: exact.cashCents,
          listCents: exact.listCents,
          freeShipping: exact.freeShipping,
          shippingCents: exact.freeShipping ? 0 : null,
          available: exact.available,
          coupon: exact.coupon,
          extra: exact.extra,
          achouPreco: exact.cardCents != null,
        }
      : readGeneric(page.body, o);
    // A página não mostrou preço (loja que monta a página em JavaScript, como Shopee e Mercado Livre): o preço continua
    // o do post e a oferta fica "não conferida". Antes ela virava "verificada" com o preço do próprio post (28/11: 4.780
    // ofertas na semana) e esse preço entrava no histórico como se fosse da loja.
    if (!v.achouPreco) {
      noteRobots(store.slug, true);
      return markNotVerified(o, "a página não mostrou o preço");
    }

    const prod = await prisma.product.upsert({
      where: { store_storeProductId: { store: store.slug, storeProductId: pid } },
      create: { store: store.slug, storeProductId: pid, canonicalUrl: finalUrl, title: v.title, imageUrl: v.image },
      update: { canonicalUrl: finalUrl, ...(v.title ? { title: v.title } : {}), ...(v.image ? { imageUrl: v.image } : {}) },
      select: { id: true },
    });

    await prisma.pricePoint.create({ data: {
      productId: prod.id,
      priceCardCents: v.priceCard,
      cashCents: v.cashCents,
      installments: v.installments,
      interest: v.interest,
      shippingCents: v.shippingCents,
      freeShipping: v.freeShipping,
      imageUrl: v.image,
      origin: "loja",
    } });

    // O preço que o post anunciou (muitas vezes com cupom, no Pix) fica guardado quando a loja mostra outro: a
    // conferência troca o preço principal pelo da página, e sem isto o "R$ 1.020 com o cupom" sumia do card e da IA.
    const antes = (o.extra ?? null) as OfferExtra | null;
    const anunciado: OfferExtra =
      antes?.anunciadoCents != null
        ? { anunciadoCents: antes.anunciadoCents, anunciadoBase: antes.anunciadoBase }
        : // Só quando a loja está mais cara que o post: mais barata é só notícia boa, o preço da loja já basta.
          !o.verifiedAt && o.priceCardCents && v.priceCard && v.priceCard > o.priceCardCents * 1.03
          ? { anunciadoCents: o.priceCardCents, ...(o.priceBasis ? { anunciadoBase: o.priceBasis } : {}) }
          : {};
    const extra: OfferExtra = { ...(v.extra ?? antes ?? {}), ...anunciado };
    await prisma.offer.update({
      where: { id: o.id },
      data: {
        productId: prod.id,
        store: store.slug,
        url: finalUrl,
        imageUrl: v.image ?? o.imageUrl,
        priceCardCents: v.priceCard,
        // "loja": o leitor exato leu cartão e Pix na página (src/lib/preco.ts sabe que o cartão é conhecido).
        priceBasis: exact && v.priceCard ? "loja" : v.installments ? "parcelado" : o.priceBasis,
        installments: v.installments,
        installmentCents: v.installmentCents,
        interest: v.interest,
        cashCents: v.cashCents ?? (exact ? null : o.cashCents),
        listPriceCents: v.listCents ?? o.listPriceCents,
        freeShipping: v.freeShipping,
        shippingCents: v.shippingCents,
        available: v.available,
        coupon: v.coupon ?? o.coupon,
        extra: jsonOrNull(Object.keys(extra).length ? extra : null),
        verifyStatus: v.priceCard ? "verificado" : "nao_verificado",
        verifyNote: v.priceCard ? (exact ? null : "leitura genérica da página") : "a página não mostrou o preço",
        verifiedAt: new Date(),
      },
    });
    // Faixa "Ao vivo" de quem tem a oferta num Alvo: preço que mudou de verdade (1% ou mais) depois de uma conferência
    // anterior, e produto que acabou.
    if (o.verifiedAt && o.priceCardCents && v.priceCard && Math.abs(v.priceCard - o.priceCardCents) >= o.priceCardCents * 0.01) {
      await logEventParaDonos("preco", o.id, o.title, { from: o.priceCardCents, to: v.priceCard, store: store.slug });
    }
    if (v.available === false && o.available !== false) await logEventParaDonos("esgotou", o.id, o.title, { store: store.slug });
    await afterPriceChange(o.id);
    noteRobots(store.slug, true);
  } catch (err) {
    // Coleta pausada pelo usuário: a oferta continua "conferindo" e é conferida quando a coleta voltar.
    if (err instanceof ColetaPausadaError) return;
    // Não deu para abrir: se o link já diz qual é o anúncio, a oferta fica ligada a ele mesmo assim.
    const ligar = (url: string | null | undefined) => ligarPeloLink(o, url).catch(() => undefined);
    if (err instanceof PausedError) {
      await ligar(decoded);
      return markNotVerified(o, err.message);
    }
    if (err instanceof RobotsError) {
      const blocked = storeForUrl(err.url);
      if (blocked && !isShortener(err.url)) noteRobots(blocked.slug, false);
      // O link chegou numa loja conhecida que não deixa abrir a página: a oferta fica com a loja, só não conferida.
      if (blocked && !o.store) await prisma.offer.update({ where: { id: o.id }, data: { store: blocked.slug } });
      await ligar(err.url);
      return markNotVerified(o, "o robots.txt da loja não permite");
    }
    await ligar(decoded);
    return markNotVerified(o, `falhou: ${(err as Error).message.slice(0, 120)}`);
  }
}

const MAX_IN_FLIGHT = 8;
const MAX_PER_STORE = 2;

/**
 * Confere as ofertas pendentes sem travar: cada passada dispara as que couberem e não espera terminar.
 * No máximo 2 por loja ao mesmo tempo, então uma loja lenta não segura as outras.
 */
export async function verifyTick() {
  if (isColetaPausada()) return;
  const pending = await pendingOffers(40);
  for (const o of pending) {
    if (inFlight.size >= MAX_IN_FLIGHT) break;
    if (inFlight.has(o.id)) continue;
    const key = o.store ?? "?";
    if ([...inFlight.values()].filter((k) => k === key).length >= MAX_PER_STORE) continue;
    void verifyOffer(o).catch((e) => console.error("[verificação] erro:", e));
  }
}
