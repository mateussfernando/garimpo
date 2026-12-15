// Coleta educada: robots.txt, 1 pedido a cada 5 a 10 s por domínio,
// cache de 10 min, pausa em 429/403/503, User-Agent fixo, sem proxy.
// Pausa pedida pelo site vale para o domínio inteiro (www, api, m...), segura até os pedidos que já estavam
// na fila, sobrevive ao reinício do worker e cresce se o site reclamar de novo: 1 h, 6 h, 24 h.
// O objetivo é nunca insistir num site que pediu para parar, para o seu IP não entrar em lista de bloqueio.

import http from "node:http";
import https from "node:https";
import { Readable, pipeline } from "node:stream";
import zlib from "node:zlib";
import { conferirUrl, lookupPublico } from "./rede";

export const USER_AGENT = "GarimpoBot/0.1 (app pessoal de ofertas; coleta educada)";
const ROBOTS_TTL = 24 * 60 * 60 * 1000;
/** Pausa por reclamação: a 1ª em 24 h vale 1 h, a 2ª 6 h, da 3ª em diante 24 h. */
const PAUSE_STEPS = [60 * 60 * 1000, 6 * 60 * 60 * 1000, 24 * 60 * 60 * 1000];
const DEFAULT_TTL = 10 * 60 * 1000;
const MAX_BODY = 3 * 1024 * 1024;
/** Teto do cache em memória do worker: evita acúmulo de páginas HTML de até 3 MB rodando dias seguidos. */
const MAX_CACHE_ENTRIES = 300;
const MAX_CACHE_BYTES = 50 * 1024 * 1024;
const MAX_AUX_ENTRIES = 500;

export type FetchResult = { url: string; status: number; body: string; location: string | null; retryAfter?: string | null };

export class PausedError extends Error {
  constructor(public host: string, public until: number) {
    super(`${host} pediu pausa até ${new Date(until).toLocaleTimeString("pt-BR")}`);
  }
}
/** O usuário apertou "Pausar coleta": nenhum site é aberto. Herda de PausedError para as fontes ficarem "pausada". */
export class ColetaPausadaError extends PausedError {
  constructor() {
    super("todos os sites", 0);
    this.message = "coleta pausada por você";
  }
}

/** Ligado pelo worker quando o botão "Pausar coleta" está apertado (app_settings "coleta"). */
let coletaPausada = false;
export function setColetaPausada(v: boolean) {
  coletaPausada = v;
}
export const isColetaPausada = () => coletaPausada;

export class RobotsError extends Error {
  constructor(public url: string) {
    super(`robots.txt não permite ${url}`);
  }
}

const nextAllowedAt = new Map<string, number>();
const chains = new Map<string, Promise<unknown>>();
/** Chave: domínio de registro ("kabum.com.br"), não o host. */
const pausedUntil = new Map<string, number>();
/** Quando cada domínio reclamou nas últimas 24 h. */
const strikes = new Map<string, number[]>();
const cache = new Map<string, { at: number; ttl: number; bytes: number; res: FetchResult }>();
let cacheBytes = 0;
const robotsCache = new Map<string, { at: number; ttl: number; rules: RobotsRules }>();

function deleteCacheKey(key: string) {
  const old = cache.get(key);
  if (!old) return;
  cache.delete(key);
  cacheBytes = Math.max(0, cacheBytes - old.bytes);
}

function pruneCache(now = Date.now(), maxEntries = MAX_CACHE_ENTRIES, maxBytes = MAX_CACHE_BYTES) {
  for (const [k, v] of cache) {
    if (now - v.at >= v.ttl) deleteCacheKey(k);
  }
  for (const k of cache.keys()) {
    if (cache.size <= maxEntries && cacheBytes <= maxBytes) break;
    deleteCacheKey(k);
  }
}

function cacheSet(key: string, res: FetchResult, ttl: number, now = Date.now(), limits?: { maxEntries?: number; maxBytes?: number }) {
  deleteCacheKey(key);
  const bytes = res.body.length * 2;
  cache.set(key, { at: now, ttl, bytes, res });
  cacheBytes += bytes;
  pruneCache(now, limits?.maxEntries ?? MAX_CACHE_ENTRIES, limits?.maxBytes ?? MAX_CACHE_BYTES);
}

type Rule = { allow: boolean; re: RegExp; len: number };
type RobotsRules = { mode: "rules"; rules: Rule[] } | { mode: "allow-all" } | { mode: "deny-all" };

let onPause: ((host: string, until: number) => void) | null = null;
export function setPauseListener(fn: (host: string, until: number) => void) {
  onPause = fn;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** "www.kabum.com.br" -> "kabum.com.br"; "s.shopee.com.br" -> "shopee.com.br"; "amzn.to" -> "amzn.to". */
export function siteOf(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, "").split(".");
  if (parts.length <= 2) return parts.join(".");
  const sld = parts[parts.length - 2];
  const twoLevel = parts[parts.length - 1].length === 2 && ["com", "net", "org", "gov", "edu", "co"].includes(sld);
  return parts.slice(twoLevel ? -3 : -2).join(".");
}

export function pausedHosts(): { host: string; until: number }[] {
  const now = Date.now();
  return [...pausedUntil.entries()].filter(([, u]) => u > now).map(([host, until]) => ({ host, until }));
}

/** Pausas gravadas no banco, lidas quando o worker sobe: o reinício não libera um site que pediu pausa. */
export function restorePauses(list: { host: string; until: number }[]) {
  const now = Date.now();
  for (const { host, until } of list) if (until > now) pausedUntil.set(siteOf(host), Math.max(until, pausedUntil.get(siteOf(host)) ?? 0));
}

function pausedFor(host: string): number | null {
  const until = pausedUntil.get(siteOf(host));
  return until && until > Date.now() ? until : null;
}

/** Retry-After em segundos ou data HTTP. */
function retryAfterMs(v: string | null): number | null {
  if (!v) return null;
  const n = Number(v);
  if (Number.isFinite(n)) return n * 1000;
  const d = Date.parse(v);
  return Number.isFinite(d) ? d - Date.now() : null;
}

function pause(host: string, retryAfter: string | null): number {
  const site = siteOf(host);
  const now = Date.now();
  const recent = (strikes.get(site) ?? []).filter((t) => now - t < 24 * 60 * 60 * 1000);
  recent.push(now);
  strikes.set(site, recent);
  const step = PAUSE_STEPS[Math.min(recent.length, PAUSE_STEPS.length) - 1];
  const until = now + Math.max(step, retryAfterMs(retryAfter) ?? 0);
  pausedUntil.set(site, Math.max(until, pausedUntil.get(site) ?? 0));
  if (pausedUntil.size > MAX_AUX_ENTRIES) {
    for (const [k, u] of pausedUntil) if (u <= now) pausedUntil.delete(k);
  }
  if (strikes.size > MAX_AUX_ENTRIES) {
    for (const [k, list] of strikes) {
      const kept = list.filter((t) => now - t < 24 * 60 * 60 * 1000);
      if (kept.length) strikes.set(k, kept);
      else strikes.delete(k);
    }
  }
  onPause?.(site, pausedUntil.get(site)!);
  return pausedUntil.get(site)!;
}

/** Enfileira por domínio, com 5 a 10 s entre pedidos ao mesmo domínio. */
function schedule<T>(host: string, fn: () => Promise<T>): Promise<T> {
  const prev = chains.get(host) ?? Promise.resolve();
  const run = prev
    .catch(() => undefined)
    .then(async () => {
      const wait = (nextAllowedAt.get(host) ?? 0) - Date.now();
      if (wait > 0) await sleep(wait);
      // Pedido que já estava na fila quando a coleta foi pausada também não sai.
      if (coletaPausada) throw new ColetaPausadaError();
      // Pedido que já estava na fila quando o site pediu pausa também não sai.
      const until = pausedFor(host);
      if (until) throw new PausedError(siteOf(host), until);
      try {
        return await fn();
      } finally {
        const now = Date.now();
        nextAllowedAt.set(host, now + 5000 + Math.random() * 5000);
        if (nextAllowedAt.size > MAX_AUX_ENTRIES) {
          for (const [h, t] of nextAllowedAt) if (t <= now) nextAllowedAt.delete(h);
        }
      }
    });
  chains.set(host, run);
  // Quando a fila do host esvazia, solta a Promise do mapa para não acumular memória.
  const release = () => {
    if (chains.get(host) === run) chains.delete(host);
  };
  run.then(release, release);
  return run;
}

/** Saltos de redirecionamento no modo "follow" (o pedido não segue sozinho: cada salto passa pela trava de rede). */
const MAX_REDIRECTS = 5;

type Pedir = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;

/**
 * Um pedido HTTP com o http/https do Node no lugar do fetch, porque o `lookup` dele passa pela trava de rede: o IP em
 * que o pedido liga é um IP conferido (o fetch perguntava ao DNS de novo, sem trava). Devolve um Response, como o fetch.
 */
const pedirPadrao: Pedir = (url, { headers, signal }) =>
  new Promise((resolve, reject) => {
    const mod = url.startsWith("https:") ? https : http;
    const req = mod.request(url, { headers: { ...headers, "Accept-Encoding": "gzip, deflate, br" }, signal, lookup: lookupPublico }, (res) => {
      // Um erro aqui escaparia da Promise e derrubaria o worker. O Response recusa status fora de 200-599 (o 999 do
      // LinkedIn): vira falha do pedido, como o site fora do ar (auditoria de 15/12).
      try {
        const cab = new Headers();
        for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) cab.set(k, Array.isArray(v) ? v.join(", ") : v);
        const enc = res.headers["content-encoding"];
        const abrir = enc === "gzip" ? zlib.createGunzip() : enc === "br" ? zlib.createBrotliDecompress() : enc === "deflate" ? zlib.createInflate() : null;
        // pipeline repassa o erro (pedido cortado, compressão quebrada) para o corpo, em vez de derrubar o worker.
        const corpo = abrir ? pipeline(res, abrir, () => undefined) : res;
        const status = res.statusCode ?? 502;
        const semCorpo = [204, 205, 304].includes(status);
        if (semCorpo) res.resume();
        resolve(new Response(semCorpo ? null : (Readable.toWeb(corpo) as unknown as ReadableStream<Uint8Array>), { status, headers: cab }));
      } catch (e) {
        res.destroy();
        reject(e);
      }
    });
    req.on("error", reject);
    req.end();
  });
let pedir: Pedir = pedirPadrao;

async function rawFetch(url: string, redirect: "follow" | "manual"): Promise<FetchResult> {
  let current = url;
  for (let hop = 0; ; hop++) {
    // Cada endereço, inclusive o de cada redirecionamento, passa pela trava de rede antes de sair.
    await conferirUrl(current);
    const res = await pedir(current, {
      signal: AbortSignal.timeout(20_000),
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "pt-BR,pt;q=0.9",
      },
    });
    const location = res.headers.get("location");
    const isRedirect = res.status >= 300 && res.status < 400 && !!location;
    if (redirect === "follow" && isRedirect && hop < MAX_REDIRECTS) {
      await res.body?.cancel();
      current = new URL(location!, current).toString();
      continue;
    }
    let body = "";
    if (!isRedirect) {
      // Só até MAX_BODY, e o resto fica no site: um arquivo grande (ou compactado para crescer) não vai inteiro à memória.
      const partes: Uint8Array[] = [];
      let lidos = 0;
      const leitor = res.body?.getReader();
      while (leitor && lidos < MAX_BODY) {
        const { done, value } = await leitor.read();
        if (done) break;
        partes.push(value);
        lidos += value.byteLength;
      }
      await leitor?.cancel();
      body = new TextDecoder("utf-8").decode(Buffer.concat(partes).subarray(0, MAX_BODY));
    } else await res.body?.cancel();
    return { url: current, status: res.status, body, location, retryAfter: res.headers.get("retry-after") };
  }
}

function parseRobots(txt: string): RobotsRules {
  const lines = txt.split(/\r?\n/).map((l) => l.replace(/#.*/, "").trim());
  type Group = { agents: string[]; rules: Rule[] };
  const groups: Group[] = [];
  let cur: Group | null = null;
  let lastWasAgent = false;
  for (const line of lines) {
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) {
        cur = { agents: [], rules: [] };
        groups.push(cur);
      }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur || (key !== "allow" && key !== "disallow")) continue;
    if (key === "disallow" && val === "") continue; // "Disallow:" vazio = libera tudo
    const pattern = val
      .replace(/[.+?^{}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*")
      .replace(/\\\$$/, "$");
    cur.rules.push({ allow: key === "allow", re: new RegExp("^" + pattern), len: val.length });
  }
  const mine = groups.find((g) => g.agents.some((a) => a !== "*" && "garimpobot".includes(a)));
  const star = groups.find((g) => g.agents.includes("*"));
  const group = mine ?? star;
  return group ? { mode: "rules", rules: group.rules } : { mode: "allow-all" };
}

async function robotsFor(origin: string, host: string): Promise<RobotsRules> {
  const hit = robotsCache.get(origin);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.rules;
  // Falha de rede não vira bloqueio: o erro sobe e a próxima passada tenta de novo.
  const res = await schedule(host, () => rawFetch(origin + "/robots.txt", "follow"));
  if (res.status === 429 || res.status === 403 || res.status === 503) {
    if (res.status !== 403 || /captcha|cloudflare|access denied|blocked/i.test(res.body)) throw new PausedError(siteOf(host), pause(host, res.retryAfter ?? null));
  }
  let rules: RobotsRules;
  let ttl = ROBOTS_TTL;
  if (res.status >= 200 && res.status < 300) rules = parseRobots(res.body);
  else if (res.status >= 400 && res.status < 500) rules = { mode: "allow-all" };
  else {
    // 5xx: o site está com problema; por segurança não coleta, e confere de novo em 10 min.
    rules = { mode: "deny-all" };
    ttl = 10 * 60 * 1000;
  }
  const now = Date.now();
  robotsCache.set(origin, { at: now, ttl, rules });
  if (robotsCache.size > MAX_AUX_ENTRIES) {
    for (const [k, v] of robotsCache) if (now - v.at >= v.ttl) robotsCache.delete(k);
  }
  return rules;
}

export async function robotsAllows(url: string): Promise<boolean> {
  const u = new URL(url);
  const rules = await robotsFor(u.origin, u.hostname);
  if (rules.mode === "allow-all") return true;
  if (rules.mode === "deny-all") return false;
  const path = u.pathname + u.search;
  let best: Rule | null = null;
  for (const r of rules.rules) {
    if (r.re.test(path) && (!best || r.len > best.len || (r.len === best.len && r.allow))) best = r;
  }
  return best ? best.allow : true;
}

export async function politeFetch(
  url: string,
  opts: { redirect?: "follow" | "manual"; ttlMs?: number } = {},
): Promise<FetchResult> {
  if (coletaPausada) throw new ColetaPausadaError();
  // Endereço da rede interna nem entra na fila (nem o robots.txt dele é pedido).
  await conferirUrl(url);
  const u = new URL(url);
  const host = u.hostname;
  const until = pausedFor(host);
  if (until) throw new PausedError(siteOf(host), until);
  const redirect = opts.redirect ?? "follow";
  const key = redirect + " " + url;
  const ttl = opts.ttlMs ?? DEFAULT_TTL;
  const now = Date.now();
  const hit = cache.get(key);
  if (hit) {
    if (now - hit.at < ttl) return hit.res;
    if (now - hit.at >= hit.ttl) deleteCacheKey(key);
  }
  if (!(await robotsAllows(url))) throw new RobotsError(url);
  const res = await schedule(host, () => rawFetch(url, redirect));
  // 429 (muitos pedidos), 403 (bloqueado) e 503 (sobrecarga ou desafio anti-robô): para tudo no domínio.
  if (res.status === 429 || res.status === 403 || res.status === 503) {
    throw new PausedError(siteOf(host), pause(host, res.retryAfter ?? null));
  }
  cacheSet(key, res, ttl);
  return res;
}

type UnshortenOpts = {
  /** Para antes de abrir este endereço (ex.: já é a página de uma loja conhecida: quem abre é a conferência). */
  pararEm?: (url: string) => boolean;
  /** Lê o destino embutido no link, sem rede (ex.: a URL da loja no parâmetro de uma rede de afiliados). */
  decodificar?: (url: string) => string;
  /** Acha o link da loja dentro da página de um site de promoção. */
  linkNaPagina?: (url: string, html: string) => string | null;
};

/** Segue redirecionamentos um a um (no máximo 5 saltos), cada salto com a fila do seu domínio. */
export async function unshorten(url: string, maxHops = 5, opts: UnshortenOpts = {}): Promise<string> {
  const proximo = (u: string) => (opts.decodificar ? opts.decodificar(u) : u);
  let current = proximo(url);
  for (let i = 0; i < maxHops; i++) {
    if (opts.pararEm?.(current)) break;
    const res = await politeFetch(current, { redirect: "manual", ttlMs: 6 * 60 * 60 * 1000 });
    if (res.status >= 300 && res.status < 400 && res.location) {
      current = proximo(new URL(res.location, current).toString());
      continue;
    }
    const naPagina = opts.linkNaPagina?.(current, res.body);
    if (naPagina && i < maxHops - 1) {
      current = proximo(naPagina);
      continue;
    }
    // Alguns encurtadores redirecionam por meta refresh ou JS simples.
    const meta = res.body.match(/http-equiv=["']?refresh["']?[^>]*url=([^"'>\s]+)/i) ?? res.body.match(/window\.location(?:\.href)?\s*=\s*["']([^"']+)["']/);
    if (meta && i < maxHops - 1) {
      current = proximo(new URL(meta[1].replace(/&amp;/g, "&"), current).toString());
      continue;
    }
    break;
  }
  return current;
}

// Usado só nos testes.
export const __test = {
  parseRobots,
  siteOf,
  rawFetch,
  pedirPadrao,
  maxBody: MAX_BODY,
  usarPedido: (p: Pedir | null) => {
    pedir = p ?? pedirPadrao;
  },
  schedule,
  cacheSet,
  pruneCache,
  stats: () => ({ cacheSize: cache.size, cacheBytes, chainsSize: chains.size }),
  clear: () => {
    cache.clear();
    cacheBytes = 0;
    chains.clear();
    nextAllowedAt.clear();
    pausedUntil.clear();
    strikes.clear();
    robotsCache.clear();
    coletaPausada = false;
  },
};
