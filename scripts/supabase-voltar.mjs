// pnpm db:voltar-local  ->  traz os dados do Supabase de volta para o banco deste PC (28/11: a Vercel pausou o site por
// uso e o app voltou a rodar só aqui). É o caminho contrário do `pnpm db:copiar-supabase`.
//
// Origem: SUPABASE_URL do .env (pooler em modo SESSÃO, porta 5432). Destino: DATABASE_URL (tem que ser o banco local),
// com as mesmas migrações. Nada da origem é mudado. Faça `pnpm db:backup` do local antes: o destino é substituído.
//
// O Supabase roda Postgres 17 e o pg_dump deste PC é o 16 (que se recusa a ler um servidor mais novo), então o dump
// sai do pg_dump 17 da imagem oficial `postgres:17-alpine` do Docker, em SQL puro. Quem grava é o psql deste PC.
// 1. Dump só dos dados do esquema public (SQL) em ~/garimpo-backups, sem as sessões de login, códigos de verificação,
//    limites de tentativa e o controle de migrações do Prisma. O arquivo também serve de backup do Supabase.
// 2. No destino, numa transação só: esvazia as tabelas e grava o dump. Ou entra tudo, ou nada.
// 3. Compara a contagem de linhas de cada tabela nos dois bancos.
import "dotenv/config";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import pg from "pg";

const origem = process.env.SUPABASE_URL;
const destino = process.env.DATABASE_URL;
if (!origem || !destino) throw new Error("Faltam SUPABASE_URL (Supabase, modo sessão) e DATABASE_URL (banco local) no .env");
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(destino)) throw new Error("DATABASE_URL não é o banco deste PC: troque o .env para o banco local antes");
if (/:6543\//.test(origem)) throw new Error("SUPABASE_URL está na porta 6543 (modo transação). Use a do modo sessão (porta 5432)");

const FORA = ["_prisma_migrations", "sessoes", "verificacoes", "limites_de_acesso"];
const psql = process.env.PG_BIN ? join(process.env.PG_BIN, process.platform === "win32" ? "psql.exe" : "psql") : "psql";
const pgEnv = (url) => {
  const u = new URL(url);
  return { PGHOST: u.hostname, PGPORT: u.port || "5432", PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: u.pathname.slice(1) };
};
const conectar = async (url, remoto) => {
  const c = new pg.Client({ connectionString: url, ssl: remoto ? { rejectUnauthorized: false } : undefined });
  await c.connect();
  return c;
};
const tabelasDe = async (c) =>
  (await c.query("select tablename from pg_tables where schemaname = 'public' order by 1")).rows.map((r) => r.tablename).filter((t) => !FORA.includes(t));
const contar = async (c) => {
  const n = {};
  for (const t of await tabelasDe(c)) n[t] = (await c.query(`select count(*)::int as n from public."${t}"`)).rows[0].n;
  return n;
};

const dir = process.env.BACKUP_DIR ?? join(homedir(), "garimpo-backups");
mkdirSync(dir, { recursive: true });
const d = new Date();
const two = (n) => String(n).padStart(2, "0");
const stamp = `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}`;
const nome = `supabase-dados-${stamp}.sql`;

// 1. Dump (a senha vai por variável de ambiente, nunca na linha de comando).
console.log("1/3 dump do Supabase (pg_dump 17 no Docker)...");
const src = { ...pgEnv(origem), PGSSLMODE: "require" };
const dump = spawnSync(
  "docker",
  [
    "run", "--rm",
    ...Object.keys(src).flatMap((k) => ["-e", k]),
    "-v", `${dir}:/out`,
    "postgres:17-alpine",
    "pg_dump", "--data-only", "--schema=public", "--disable-triggers", "--no-owner", "--no-privileges",
    ...FORA.map((t) => `--exclude-table=public.${t}`),
    "-f", `/out/${nome}`,
  ],
  { env: { ...process.env, ...src }, stdio: "inherit" },
);
if (dump.status !== 0) process.exit(dump.status ?? 1);
const arquivo = join(dir, nome);
console.log(`   ${arquivo} (${(statSync(arquivo).size / 1e6).toFixed(1)} MB)`);

// 2. Grava no local numa transação só. O pg_dump 17 escreve `SET transaction_timeout`, que o Postgres 16 não conhece.
console.log("2/3 gravando no banco local (uma transação)...");
const local = await conectar(destino, false);
const tabelas = await tabelasDe(local);
await local.end();
const sql = readFileSync(arquivo, "utf8").replace(/^SET transaction_timeout = .*$/gm, "");
const limpo = join(dir, `${nome}.local.sql`);
writeFileSync(
  limpo,
  [
    "\\set ON_ERROR_STOP on",
    "BEGIN;",
    `TRUNCATE ${tabelas.map((t) => `public."${t}"`).join(", ")} RESTART IDENTITY CASCADE;`,
    sql,
    "COMMIT;",
  ].join("\n"),
);
const restore = spawnSync(psql, ["-q", "-X", "-f", limpo], { env: { ...process.env, ...pgEnv(destino) }, stdio: ["ignore", "ignore", "inherit"] });
if (restore.status !== 0) {
  console.error("A gravação falhou e foi desfeita: o banco local ficou como estava.");
  process.exit(restore.status ?? 1);
}

// 3. Confere.
console.log("3/3 conferindo as contagens...");
const a = await conectar(origem, true);
const b = await conectar(destino, false);
const [na, nb] = [await contar(a), await contar(b)];
await a.end();
await b.end();
let dif = 0;
for (const t of Object.keys(na)) {
  if (na[t] !== nb[t]) {
    dif++;
    console.log(`   ${t}: Supabase ${na[t]} · local ${nb[t] ?? "sem a tabela"}`);
  }
}
console.log(dif ? `${dif} tabela(s) com contagem diferente (o worker ainda gravando no Supabase?)` : `ok: ${Object.keys(na).length} tabelas com as mesmas contagens`);
