// pnpm ml conectar           liga o app à sua conta do Mercado Livre (OAuth com PKCE; uma vez, ou de novo após 6 meses)
// pnpm ml testar "<título>"  busca no catálogo e mostra os anúncios do primeiro produto (para conferir que funciona)
// Precisa de ML_CLIENT_ID, ML_CLIENT_SECRET e ML_REDIRECT_URI no .env (passo a passo em docs/apis-lojas.md).
import "dotenv/config";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { anunciosDoProduto, buscarNoCatalogo, codigoDoRetorno, mlConfigurado, mlGet, novoPkce, trocarCodigo, urlDeAutorizacao } from "../worker/lojas/mercadolivre";

async function conectar() {
  const { verifier, challenge } = novoPkce();
  const state = randomBytes(12).toString("hex");
  const url = urlDeAutorizacao({ clientId: process.env.ML_CLIENT_ID!, redirectUri: process.env.ML_REDIRECT_URI!, state, challenge });
  console.log("1. Abra este endereço, entre com a sua conta do Mercado Livre e autorize o Garimpo:\n");
  console.log(url + "\n");
  if (process.platform === "win32") spawn("cmd", ["/c", "start", "", url.replace(/&/g, "^&")], { stdio: "ignore", windowsHide: true });
  console.log("2. O navegador vai para o endereço de retorno (pode aparecer erro de página: tudo bem).");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const colado = await rl.question("3. Copie o endereço inteiro da barra do navegador e cole aqui: ");
  rl.close();
  const r = codigoDoRetorno(colado);
  if (!r) throw new Error("não achei o code no que foi colado");
  if (r.state && r.state !== state) throw new Error("o state não confere: comece de novo com `pnpm ml conectar`");
  await trocarCodigo(r.code, verifier);
  const eu = await mlGet<{ nickname?: string; id?: number }>("/users/me");
  console.log(`\nConectado como ${eu.nickname ?? "?"} (id ${eu.id ?? "?"}). O token renova sozinho; vale 6 meses sem uso.`);
}

async function testar(q: string) {
  const busca = await buscarNoCatalogo(q);
  const lista = busca.results ?? [];
  console.log(`${lista.length} produto(s) no catálogo para "${q}":`);
  for (const p of lista) console.log(`  ${p.id}  ${p.name ?? ""}`);
  if (!lista[0]) return;
  const anuncios = await anunciosDoProduto(lista[0].id, 3);
  console.log(`\nAnúncios de ${lista[0].id} (resposta crua, para ver os campos):`);
  console.log(JSON.stringify(anuncios.results ?? anuncios, null, 2).slice(0, 4000));
}

async function main() {
  const [acao, ...resto] = process.argv.slice(2);
  if (!mlConfigurado()) throw new Error("faltam ML_CLIENT_ID, ML_CLIENT_SECRET e ML_REDIRECT_URI no .env (docs/apis-lojas.md)");
  if (acao === "conectar") return conectar();
  if (acao === "testar" && resto.length) return testar(resto.join(" "));
  console.log('uso: pnpm ml conectar | pnpm ml testar "<título do produto>"');
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error((e as Error).message);
    process.exit(1);
  });
