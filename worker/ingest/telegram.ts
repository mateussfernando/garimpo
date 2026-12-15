// Escuta do Telegram (GramJS), SOMENTE LEITURA.
// Nunca envia mensagem, não entra em grupo, não marca como lida e ignora conversas individuais.
//
// Como funciona:
// 1. Lista seus grupos e canais a cada minuto e grava cada um em `sources` (kind "telegram").
//    Só os de promoção ligam sozinhos; os outros você decide na tela Fontes.
// 2. De cada canal ligado, lê as mensagens que ainda não leu, das últimas 24 h (na primeira vez, só as 30 mais novas).
// 3. Mensagem nova chega por evento, em segundos. A leitura de 1 em 1 minuto é a rede de segurança:
//    se um evento se perder, a mensagem entra na próxima passada.
// 4. Oferta que vem daqui é conferida na loja na hora (via rápida), sem esperar a fila.
import { Client } from "pg";
import { Api, TelegramClient } from "telegram";
import { NewMessage, type NewMessageEvent } from "telegram/events";
import { StringSession } from "telegram/sessions";
import { hostOf } from "@/config/stores";
import { isOffTopicGroup, isPromoGroup } from "@/config/telegram-filter";
import { CMD_CHANNEL, pgConfig } from "@/lib/db";
import { TelegramCmdSchema, lerComando } from "../comandos";
import { prisma } from "@/lib/db/prisma";
import { codigoDoConvite, normalizarConvite, porQueNaoAbre } from "@/lib/convites";
import { CONVITES_DENTRO_KEY, CONVITES_RECUSADOS_KEY, getSetting, setSetting } from "@/lib/settings";
import { asJson, json } from "@/lib/db/types";
import type { SourceStats } from "@/lib/db/types";
import { alvosDoSistema, ingestRaw, notify } from "../pipeline";
import { verifyNow } from "../verify/verify";
import { offerFromMessage } from "./message";

const INVITE_RE = /(?:https?:\/\/)?(t\.me\/(?:\+|joinchat\/)[A-Za-z0-9_-]{8,}|t\.me\/[A-Za-z][A-Za-z0-9_]{4,}|chat\.whatsapp\.com\/[A-Za-z0-9]{10,}|whatsapp\.com\/channel\/[A-Za-z0-9]{10,})/gi;
const REFRESH_EVERY = 60 * 1000;
const FLUSH_EVERY = 10 * 1000;
const BACKFILL_LIMIT = 30;
const BACKFILL_HOURS = 24;
const CATCHUP_LIMIT = 1000;

type Peer = Parameters<TelegramClient["getMessages"]>[0];
type Chat = {
  key: string;
  sourceId: number;
  name: string;
  username: string | null;
  peer: Peer;
  stats: SourceStats;
  lastMessageAt: Date | null;
  dirty: boolean;
  chain: Promise<void>;
  /** Sites dos links de mensagens que não tinham loja conhecida. Serve para descobrir encurtador ou loja que falta na lista. */
  unknownHosts: Map<string, number>;
};

/**
 * Texto da mensagem mais os links que não aparecem no texto: os de palavras clicáveis ("COMPRE AQUI")
 * e os dos botões embaixo da mensagem. Muitos canais de oferta só põem o link da loja ali.
 */
function textWithLinks(m: { message?: string; entities?: unknown; replyMarkup?: unknown }): string {
  const links: string[] = [];
  for (const e of (Array.isArray(m.entities) ? m.entities : []) as { url?: unknown }[]) {
    if (typeof e.url === "string") links.push(e.url);
  }
  const rows = (m.replyMarkup as { rows?: { buttons?: { url?: unknown }[] }[] } | undefined)?.rows;
  for (const r of Array.isArray(rows) ? rows : []) {
    for (const b of r.buttons ?? []) if (typeof b.url === "string") links.push(b.url);
  }
  const text = m.message ?? "";
  const extra = [...new Set(links)].filter((l) => !text.includes(l));
  return [text, ...extra].join(String.fromCharCode(10));
}

const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const freshStats = (lastId = 0): SourceStats => ({ day: today(), read: 0, withLink: 0, touched: 0, offers: 0, lastId });

/** Guarda convites (t.me, chat.whatsapp.com) vistos nas mensagens. O app nunca entra sozinho em nenhum. */
async function saveInvites(text: string, ownUsername: string | null, from: string | null) {
  // O código de convite privado diferencia maiúsculas (até 25/11 era gravado em minúsculas e não abria).
  const found = new Set<string>((text.match(INVITE_RE) ?? []).map(normalizarConvite));
  for (const link of found) {
    if (/^t\.me\/(c|s)\//.test(link) || (ownUsername && link === `t.me/${ownUsername.toLowerCase()}`)) continue;
    const kind = link.startsWith("t.me") ? "telegram" : "whatsapp";
    await prisma.invite
      .upsert({ where: { link }, create: { link, kind, fromSource: from }, update: { mentions: { increment: 1 }, lastSeenAt: new Date() } })
      .catch(() => undefined);
  }
}

export function telegramCredentials() {
  const apiId = Number(process.env.TELEGRAM_API_ID);
  const apiHash = process.env.TELEGRAM_API_HASH ?? "";
  const session = process.env.TELEGRAM_SESSION ?? "";
  return { apiId, apiHash, session, ok: Number.isFinite(apiId) && apiId > 0 && !!apiHash };
}

export async function startTelegram() {
  const cred = telegramCredentials();
  if (!cred.ok) {
    console.warn("[telegram] falta TELEGRAM_API_ID/TELEGRAM_API_HASH no .env. Escuta desligada.");
    return;
  }
  if (!cred.session) {
    console.warn("[telegram] falta TELEGRAM_SESSION. Rode `pnpm telegram:login` uma vez e cole a sessão no .env. Escuta desligada.");
    return;
  }

  const client = new TelegramClient(new StringSession(cred.session), cred.apiId, cred.apiHash, {
    connectionRetries: 10,
    autoReconnect: true,
  });
  await client.connect();
  if (!(await client.checkAuthorization())) {
    console.warn("[telegram] a sessão não vale mais. Rode `pnpm telegram:login` de novo.");
    await client.disconnect();
    return;
  }

  const chats = new Map<string, Chat>();
  // Entra qualquer produto com link de loja: quem escolhe são os grupos em que o usuário está.
  // Os Alvos só servem para classificar a oferta e escolher o título.
  let alvos = await alvosDoSistema();
  setInterval(() => alvosDoSistema().then((a) => (alvos = a)).catch(() => undefined), REFRESH_EVERY);

  /** Uma mensagem por vez em cada chat, na ordem, para o contador e o `lastId` nunca se atropelarem. */
  const enqueue = (chat: Chat, job: () => Promise<void>) => {
    chat.chain = chat.chain.then(job).catch((e) => console.error(`[telegram] erro em ${chat.name}:`, (e as Error).message));
    return chat.chain;
  };

  async function handleMessage(chat: Chat, msg: { id: number; text: string; date: number }) {
    if (msg.id <= chat.stats.lastId) return; // já lida (o evento e a leitura de segurança podem trazer a mesma)
    if (chat.stats.day !== today()) chat.stats = freshStats(chat.stats.lastId);
    chat.stats.lastId = msg.id;
    chat.stats.read++;
    chat.lastMessageAt = new Date(msg.date * 1000);
    chat.dirty = true;
    if (!msg.text.trim()) return;
    void saveInvites(msg.text, chat.username, chat.name);
    const verdict = offerFromMessage(msg.text, alvos);
    if (verdict.kind === "sem-link") {
      for (const u of msg.text.match(/https?:\/\/[^\s<>"')\]]+/gi) ?? []) {
        const host = hostOf(u);
        if (host && !/^(t\.me|telegram\.me)$/.test(host) && chat.unknownHosts.size < 40) chat.unknownHosts.set(host, (chat.unknownHosts.get(host) ?? 0) + 1);
      }
    }
    if (verdict.kind === "vazia" || verdict.kind === "sem-link") return;
    chat.stats.withLink++;
    if (verdict.kind === "sem-produto") return;
    chat.stats.touched++;
    const offerId = await ingestRaw({
      sourceId: chat.sourceId,
      externalId: `${chat.key}/${msg.id}`,
      title: verdict.title,
      text: msg.text,
      url: chat.username ? `https://t.me/${chat.username}/${msg.id}` : null,
      outboundUrl: verdict.outboundUrl,
      imageUrl: null,
    });
    if (!offerId) return;
    chat.stats.offers++;
    const t0 = Date.now();
    console.log(`[telegram] oferta ${offerId} de ${chat.name}: ${verdict.title.slice(0, 70)}`);
    // Via rápida: confere na loja já. Não espera terminar para ler a próxima mensagem.
    void verifyNow(offerId)
      .then(() => console.log(`[telegram] oferta ${offerId} conferida em ${((Date.now() - t0) / 1000).toFixed(1)} s`))
      .catch((e) => console.error("[telegram] erro na via rápida:", (e as Error).message));
  }

  /** Lê o que ainda não foi lido do chat, das últimas 24 h. Na primeira vez, só as 30 mais novas. */
  async function catchUp(chat: Chat) {
    const first = chat.stats.lastId === 0;
    const cutoff = Date.now() / 1000 - BACKFILL_HOURS * 3600;
    let msgs: Api.Message[] = [];
    if (first) msgs = await client.getMessages(chat.peer, { limit: BACKFILL_LIMIT });
    else {
      // Tudo desde a última lida, e não só as 30 mais novas: com o app fechado a noite toda, o resto ficava para trás para
      // sempre (auditoria de 15/12). Vem da mais nova para a mais antiga, 100 por pedido; para no corte de 24 h.
      // shortcut: até CATCHUP_LIMIT por canal; um canal que poste mais que isso em 24 h perde as mais antigas.
      for await (const m of client.iterMessages(chat.peer, { minId: chat.stats.lastId, limit: CATCHUP_LIMIT })) {
        if (m.date < cutoff) break;
        msgs.push(m);
      }
    }
    const list = msgs.filter((m) => m.id > chat.stats.lastId && m.date >= cutoff).sort((a, b) => a.id - b.id);
    const before = { ...chat.stats };
    for (const m of list) await handleMessage(chat, { id: m.id, text: textWithLinks(m), date: m.date });
    if (first) {
      // Marca o ponto de partida mesmo se não havia nada nas últimas 24 h, para não reler tudo na próxima vez.
      const newest = msgs.reduce((mx, m) => Math.max(mx, m.id), chat.stats.lastId);
      if (newest > chat.stats.lastId) {
        chat.stats.lastId = newest;
        chat.dirty = true;
      }
      console.log(
        `[telegram] ${chat.name}: ${chat.stats.read - before.read} lidas das últimas ${BACKFILL_HOURS} h, ${chat.stats.withLink - before.withLink} com link de loja, ${chat.stats.touched - before.touched} com produto, ${chat.stats.offers - before.offers} ofertas`,
      );
      const hosts = [...chat.unknownHosts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
      if (hosts.length) console.log(`[telegram] ${chat.name}: links sem loja conhecida: ${hosts.map(([h, n]) => `${h} (${n})`).join(", ")}`);
    }
  }

  async function syncDialogs() {
    const dialogs = await client.getDialogs({ limit: 300 });
    let on = 0;
    let off = 0;
    for (const d of dialogs) {
      if (!(d.isGroup || d.isChannel)) continue; // conversa individual: nunca
      const id = String(d.id);
      const name = d.title || d.name || id;
      const username = (d.entity as { username?: string } | undefined)?.username ?? null;
      const slug = `tg-${id}`;
      const url = username ? `https://t.me/${username}` : `telegram:${id}`;
      let row = await prisma.source.findUnique({ where: { slug } });
      if (!row) {
        row = await prisma.source.create({ data: { slug, kind: "telegram", name, url, isActive: isPromoGroup(name) } });
        console.log(`[telegram] fonte nova: ${name} (${row.isActive ? "ligada" : "desligada"})`);
      } else if (row.isActive && !row.decision && isOffTopicGroup(name)) {
        // Grupo de outro assunto que tinha ligado sozinho: desliga.
        row = await prisma.source.update({ where: { id: row.id }, data: { name, url, isActive: false } });
        console.log(`[telegram] desligado (outro assunto): ${name}`);
      } else if (row.name !== name || row.url !== url) {
        await prisma.source.update({ where: { id: row.id }, data: { name, url } });
      }
      await prisma.source.update({ where: { id: row.id }, data: { lastRunAt: new Date() } });

      if (!row.isActive) {
        chats.delete(id);
        off++;
        continue;
      }
      on++;
      const peer = (d.inputEntity ?? d.entity) as Peer;
      let chat = chats.get(id);
      if (!chat) {
        chat = {
          key: id,
          sourceId: row.id,
          name,
          username,
          peer,
          stats: asJson<SourceStats | null>(row.stats) ?? freshStats(),
          lastMessageAt: row.lastMessageAt,
          dirty: false,
          chain: Promise.resolve(),
          unknownHosts: new Map(),
        };
        chats.set(id, chat);
        const c = chat;
        void enqueue(c, () => catchUp(c)); // primeira leitura deste canal nesta execução
      } else {
        chat.name = name;
        chat.username = username;
        chat.peer = peer;
        // Rede de segurança: a última mensagem do canal é mais nova do que a última lida? Então lê o que faltou.
        const top = d.message?.id ?? 0;
        if (top > chat.stats.lastId) {
          const c = chat;
          void enqueue(c, () => catchUp(c));
        }
      }
    }
    void conferirConvitesPrivados().catch((e) => console.error("[telegram] erro ao conferir convites:", (e as Error).message));
    return { on, off };
  }

  /**
   * Convites privados (t.me/+…, t.me/joinchat/…) vistos nas mensagens: a conta já está nesse grupo? Pergunta ao
   * Telegram com messages.CheckChatInvite, que só consulta (nunca entra). Cada convite é conferido no máximo
   * uma vez por dia. Os que a conta já tem vão para app_settings, e a tela Fontes não os mostra.
   */
  const conferidoEm = new Map<string, number>();
  async function conferirConvitesPrivados() {
    const convites = await prisma.invite.findMany({
      where: { dismissed: false, kind: "telegram", lastSeenAt: { gte: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000) } },
      select: { link: true },
    });
    const dentro = new Set((await getSetting<string[]>(CONVITES_DENTRO_KEY))?.value ?? []);
    const recusados = new Set((await getSetting<string[]>(CONVITES_RECUSADOS_KEY))?.value ?? []);
    let mudou = false;
    let mudouRecusados = false;
    for (const { link } of convites) {
      const hash = codigoDoConvite(link);
      // Sem código, já recusado ou gravado sem as maiúsculas: não adianta perguntar ao Telegram.
      if (!hash || porQueNaoAbre(link, recusados) || Date.now() - (conferidoEm.get(link) ?? 0) < 24 * 60 * 60 * 1000) continue;
      conferidoEm.set(link, Date.now());
      try {
        const r = await client.invoke(new Api.messages.CheckChatInvite({ hash }));
        const ja = r.className === "ChatInviteAlready";
        if (ja !== dentro.has(link)) {
          if (ja) dentro.add(link);
          else dentro.delete(link);
          mudou = true;
        }
      } catch (e) {
        // Vencido ou inexistente: vai para "Não abrem" na tela. Outro erro (FLOOD_WAIT, rede) fica para o dia seguinte.
        if (/INVITE_HASH_(INVALID|EXPIRED)/.test((e as Error).message ?? "")) {
          recusados.add(link);
          mudouRecusados = true;
        }
      }
    }
    if (mudouRecusados) await setSetting(CONVITES_RECUSADOS_KEY, [...recusados]);
    if (mudou || mudouRecusados) {
      if (mudou) await setSetting(CONVITES_DENTRO_KEY, [...dentro]);
      await notify({ type: "source" });
    }
  }

  /** Grava os contadores dos canais que mudaram e avisa as telas. */
  async function flush() {
    let any = false;
    for (const chat of chats.values()) {
      if (!chat.dirty) continue;
      chat.dirty = false;
      any = true;
      await prisma.source.update({ where: { id: chat.sourceId }, data: { stats: json(chat.stats), lastMessageAt: chat.lastMessageAt } });
    }
    if (any) await notify({ type: "source" });
  }
  setInterval(() => flush().catch((e) => console.error("[telegram] erro ao gravar contadores:", (e as Error).message)), FLUSH_EVERY);

  // A tela Fontes avisa por pg_notify quando o usuário muda uma fonte ou pede "Procurar de novo".
  const cmd = new Client(pgConfig());
  await cmd.connect();
  await cmd.query(`LISTEN ${CMD_CHANNEL}`);
  // Vários pedidos seguidos viram uma leitura só, no máximo uma a cada 15 s: a lista de chats vem do Telegram, e
  // pedir demais faz o Telegram travar a conta por um tempo (FloodWait).
  let syncing = false;
  let again = false;
  let lastSync = 0;
  const syncAgora = async (): Promise<void> => {
    if (syncing) {
      again = true;
      return;
    }
    syncing = true;
    try {
      const wait = lastSync + 15_000 - Date.now();
      if (wait > 0) await new Promise((ok) => setTimeout(ok, wait));
      lastSync = Date.now();
      await syncDialogs();
      await notify({ type: "source" });
    } catch (e) {
      console.error("[telegram] erro ao listar chats:", e);
    } finally {
      syncing = false;
      if (again) {
        again = false;
        void syncAgora();
      }
    }
  };
  cmd.on("notification", (n) => {
    if (lerComando(TelegramCmdSchema, n.payload, "telegram")) void syncAgora();
  });
  cmd.on("error", (e) => console.error("[telegram] canal de comandos caiu:", e.message));

  const first = await syncDialogs();
  console.log(`[telegram] escutando ${first.on} grupos/canais (${first.off} desligados em sources)`);
  setInterval(() => syncDialogs().catch((e) => console.error("[telegram] erro ao listar chats:", (e as Error).message)), REFRESH_EVERY);

  client.addEventHandler((event: NewMessageEvent) => {
    const msg = event.message;
    if (event.isPrivate || msg.out) return; // nunca conversas individuais nem o que eu mesmo enviei
    const chat = chats.get(String(event.chatId));
    if (!chat) return;
    void enqueue(chat, () => handleMessage(chat, { id: msg.id, text: textWithLinks(msg), date: msg.date }));
  }, new NewMessage({ incoming: true }));
}
