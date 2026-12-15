import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { servidorGarimpo } from "./servidor";

// O MCP fica aberto na internet (chave ou OAuth) e cada ferramenta confere a permissão à mão: uma conta sem permissão
// nenhuma tem de ouvir "não tem a permissão" de todas, antes de qualquer leitura do banco (auditoria de 15/12).
// Ferramenta nova com campo obrigatório: ponha um exemplo em ARGS, senão o teste falha pelo formato e avisa.
const ARGS: Record<string, Record<string, unknown>> = {
  ver_oferta: { id: 1 },
  marcar_oferta: { id: 1, vigiar: true },
  criar_alvo: { nome: "Monitor 27", termos: ["monitor 27"] },
  editar_alvo: { id: 1, acao: "ligar" },
  controlar_ia: { acao: "pausar" },
};

describe("MCP: permissões", () => {
  it("conta sem permissão é recusada em todas as ferramentas", async () => {
    const semNada = { id: 1, name: "Teste", email: "t@t", image: null, cargo: { id: 0, slug: "nenhum", nome: "Sem cargo" }, permissoes: [] };
    const [lado, outro] = InMemoryTransport.createLinkedPair();
    await servidorGarimpo(semNada).connect(lado);
    const client = new Client({ name: "teste", version: "1" });
    await client.connect(outro);
    const { tools } = await client.listTools();
    expect(tools.length).toBeGreaterThanOrEqual(11);
    for (const t of tools) {
      const r = (await client.callTool({ name: t.name, arguments: ARGS[t.name] ?? {} })) as { isError?: boolean; content: { text: string }[] };
      expect(r.isError, t.name).toBe(true);
      expect(r.content[0].text, t.name).toMatch(/não tem a permissão/);
    }
    await client.close();
  });
});
