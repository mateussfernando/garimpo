// Peças sem banco da gravação em lote (reclassificação e notas): no Supabase cada ida e volta leva ~70 ms, então
// o worker lê e grava em blocos, com um comando por bloco, e não um por oferta.
import { isShortener, storeForUrl } from "@/config/stores";
import { couponFromPost, couponKey, couponsFromPost, type CouponInfo } from "./parse/coupons";

/** Divide uma lista em blocos de até `n`. */
export function blocos<T>(lista: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < lista.length; i += n) out.push(lista.slice(i, i + n));
  return out;
}

export type PostCupom = {
  offerId: number;
  isCoupon: boolean;
  title: string;
  text: string;
  code: string | null;
  store: string | null;
  url: string | null;
  postUrl: string | null;
  /** Quando o post foi visto (na reclassificação, a data da oferta; senão, agora). */
  seenAt?: Date;
};

/** Uma linha de `coupons` pronta para gravar (as colunas, com os nomes do banco). */
export type LinhaCupom = {
  key: string;
  store: string | null;
  code: string | null;
  title: string;
  discount_kind: CouponInfo["discountKind"];
  discount_value: number | null;
  cap_cents: number | null;
  min_cents: number | null;
  conditions: string[];
  url: string | null;
  post_url: string | null;
  offer_ids: number[];
  source_names: string[];
  for_product: string | null;
  first_seen_at: string;
  last_seen_at: string;
};

/**
 * Os cupons de um post. Post de cupom: um por cupom listado. Post de produto com código citado: o cupom vale para
 * aquele produto. Post de produto sem código: nenhum.
 */
export function cuponsDoPost(p: PostCupom, sourceName: string | null): LinhaCupom[] {
  let list: CouponInfo[];
  if (p.isCoupon) list = couponsFromPost(p.title, p.text).filter((c) => c.code || c.discountKind);
  else if (p.code) list = [{ ...couponFromPost(p.title, p.text), code: p.code }];
  else return [];
  const quando = (p.seenAt ?? new Date()).toISOString();
  return list.map((c) => {
    const store = c.storeFromText ?? p.store;
    return {
      key: couponKey(store, c, p.title),
      store,
      code: c.code,
      title: p.title.slice(0, 200),
      discount_kind: c.discountKind,
      discount_value: c.discountValue,
      cap_cents: c.capCents,
      min_cents: c.minCents,
      conditions: c.conditions,
      // Só link de loja (ou encurtador de loja) serve para resgatar; canal de WhatsApp ou Telegram não.
      url: p.url && (storeForUrl(p.url) || isShortener(p.url)) && !/whatsapp\.com|t\.me\//.test(p.url) ? p.url : null,
      post_url: p.postUrl,
      offer_ids: [p.offerId],
      source_names: sourceName ? [sourceName] : [],
      for_product: p.isCoupon ? null : p.title.slice(0, 200),
      first_seen_at: quando,
      last_seen_at: quando,
    };
  });
}

const unir = <T>(a: T[], b: T[]) => [...new Set([...a, ...b])];

/**
 * Junta as linhas com a mesma chave, na ordem em que chegaram, com a mesma regra do "on conflict" da gravação:
 * título do último, campos de desconto e links do último que tinha, listas sem repetir, primeiro e último dia.
 * Um comando de insert não pode tocar a mesma chave duas vezes, por isso a junção vem antes.
 */
export function juntarCupons(linhas: LinhaCupom[]): LinhaCupom[] {
  const by = new Map<string, LinhaCupom>();
  for (const l of linhas) {
    const cur = by.get(l.key);
    if (!cur) {
      by.set(l.key, { ...l, conditions: [...new Set(l.conditions)], offer_ids: [...new Set(l.offer_ids)], source_names: [...new Set(l.source_names)] });
      continue;
    }
    by.set(l.key, {
      ...cur,
      title: l.title,
      discount_kind: l.discount_kind ?? cur.discount_kind,
      discount_value: l.discount_value ?? cur.discount_value,
      cap_cents: l.cap_cents ?? cur.cap_cents,
      min_cents: l.min_cents ?? cur.min_cents,
      conditions: unir(cur.conditions, l.conditions),
      url: l.url ?? cur.url,
      post_url: l.post_url ?? cur.post_url,
      offer_ids: unir(cur.offer_ids, l.offer_ids),
      source_names: unir(cur.source_names, l.source_names),
      first_seen_at: l.first_seen_at < cur.first_seen_at ? l.first_seen_at : cur.first_seen_at,
      last_seen_at: l.last_seen_at > cur.last_seen_at ? l.last_seen_at : cur.last_seen_at,
    });
  }
  return [...by.values()];
}
