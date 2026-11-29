// API oficial do Mercado Livre (api.mercadolibre.com), para conferir o preço das ofertas que chegam pelo link de lista
// do afiliado (mercadolivre.com.br/social/..., 1 em 3 ofertas da Black Friday; o robots.txt barra a página).
//
// Sem token a API nega tudo (29/11: busca e item dão 403, catálogo dá 401). O token sai do OAuth 2.0 da conta do
// usuário (developers.mercadolivre.com.br, "Autenticação e Autorização"): código de autorização com PKCE (S256);
// o access token vale 6 h e o refresh token é de uso único, vale 6 meses e é trocado a cada renovação. Os dois ficam
// em app_settings ("ml_token"), no banco deste PC. Configuração no .env: ML_CLIENT_ID, ML_CLIENT_SECRET e
// ML_REDIRECT_URI (igual ao cadastrado na aplicação, sem partes variáveis). Passo a passo em docs/apis-lojas.md.
import { createHash, randomBytes } from "node:crypto";
import { getSetting, setSetting } from "@/lib/settings";

const API = "https://api.mercadolibre.com";
const AUTORIZACAO = "https://auth.mercadolivre.com.br/authorization";
export const ML_TOKEN_KEY = "ml_token";

export type TokenMl = { access: string; refresh: string; expiraEm: number; userId: number | null };

/** O .env tem a aplicação do Mercado Livre? Sem ela, nada aqui é chamado. */
export function mlConfigurado(): boolean {
  return !!(process.env.ML_CLIENT_ID && process.env.ML_CLIENT_SECRET && process.env.ML_REDIRECT_URI);
}

const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** PKCE: o verificador fica com quem pede; o desafio (SHA-256 dele) vai na URL de autorização. */
export function novoPkce(): { verifier: string; challenge: string } {
  const verifier = b64url(randomBytes(48));
  return { verifier, challenge: b64url(createHash("sha256").update(verifier).digest()) };
}

/** A URL que o usuário abre no navegador para autorizar a aplicação na conta dele. */
export function urlDeAutorizacao(o: { clientId: string; redirectUri: string; state: string; challenge: string }): string {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: o.clientId,
    redirect_uri: o.redirectUri,
    state: o.state,
    code_challenge: o.challenge,
    code_challenge_method: "S256",
  });
  return `${AUTORIZACAO}?${q.toString()}`;
}

/** Tira o code e o state do endereço para onde o Mercado Livre mandou o navegador (ou aceita o code puro). */
export function codigoDoRetorno(colado: string): { code: string; state: string | null } | null {
  const t = colado.trim();
  if (/^TG-[\w-]+$/.test(t)) return { code: t, state: null };
  try {
    const u = new URL(t);
    const code = u.searchParams.get("code");
    return code ? { code, state: u.searchParams.get("state") } : null;
  } catch {
    return null;
  }
}

type RespostaToken = { access_token: string; refresh_token: string; expires_in: number; user_id?: number };

async function pedirToken(campos: Record<string, string>): Promise<TokenMl> {
  const res = await fetch(`${API}/oauth/token`, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.ML_CLIENT_ID ?? "", client_secret: process.env.ML_CLIENT_SECRET ?? "", ...campos }),
  });
  const j = (await res.json().catch(() => ({}))) as Partial<RespostaToken> & { error?: string; message?: string };
  if (!res.ok || !j.access_token || !j.refresh_token) throw new Error(`Mercado Livre recusou o token (${res.status}): ${j.error ?? j.message ?? "sem detalhe"}`);
  const t: TokenMl = { access: j.access_token, refresh: j.refresh_token, expiraEm: Date.now() + (j.expires_in ?? 21600) * 1000, userId: j.user_id ?? null };
  // Grava antes de usar: o refresh token anterior já não vale mais.
  await setSetting(ML_TOKEN_KEY, t);
  return t;
}

/** Troca o código da autorização pelo primeiro par de tokens (pnpm ml conectar). */
export function trocarCodigo(code: string, verifier: string): Promise<TokenMl> {
  return pedirToken({ grant_type: "authorization_code", code, redirect_uri: process.env.ML_REDIRECT_URI ?? "", code_verifier: verifier });
}

let renovando: Promise<TokenMl> | null = null;

/** Um access token válido; renova quando faltam menos de 5 min (uma renovação por vez: o refresh é de uso único). */
async function token(forcar = false): Promise<string> {
  const salvo = (await getSetting<TokenMl>(ML_TOKEN_KEY))?.value;
  if (!salvo) throw new Error("Mercado Livre sem conexão: rode `pnpm ml conectar`");
  if (!forcar && salvo.expiraEm - Date.now() > 5 * 60 * 1000) return salvo.access;
  renovando ??= pedirToken({ grant_type: "refresh_token", refresh_token: salvo.refresh }).finally(() => (renovando = null));
  return (await renovando).access;
}

/** Erro 429 da API: quem chama espera e tenta depois (a API pede alguns segundos). */
export class MlLimiteError extends Error {}

/** GET na API com o token; um 401 renova o token e tenta de novo uma vez. */
export async function mlGet<T>(caminho: string): Promise<T> {
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const res = await fetch(`${API}${caminho}`, { headers: { authorization: `Bearer ${await token(tentativa > 0)}`, accept: "application/json" } });
    if (res.status === 401 && tentativa === 0) continue;
    if (res.status === 429) throw new MlLimiteError("Mercado Livre pediu para esperar (429)");
    if (!res.ok) throw new Error(`Mercado Livre respondeu ${res.status} em ${caminho.split("?")[0]}`);
    return (await res.json()) as T;
  }
  throw new Error("Mercado Livre recusou o token renovado");
}

/** Busca no catálogo de produtos do Mercado Livre Brasil pelo título. */
export function buscarNoCatalogo(q: string, limite = 5) {
  return mlGet<{ results?: { id: string; name?: string; status?: string }[] }>(
    `/products/search?status=active&site_id=MLB&q=${encodeURIComponent(q.slice(0, 120))}&limit=${limite}`,
  );
}

/** Os anúncios (com preço) de um produto do catálogo. */
export function anunciosDoProduto(productId: string, limite = 5) {
  return mlGet<{ results?: Record<string, unknown>[] }>(`/products/${encodeURIComponent(productId)}/items?limit=${limite}`);
}
