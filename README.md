# Garimpo

App de monitoramento de ofertas e histórico de preços para o varejo brasileiro, com foco no preço real (cartão parcelado ou Pix), nota única de 0 a 10, comparação entre lojas, alertas de Alvos e cupons ao vivo.

## O que o app faz

- **Vitrine ao vivo (`/`)**: grade de ofertas agrupadas por produto entre várias lojas, com preço principal (cartão ou Pix), parcelas/juros, frete, selos de histórico (`Menor em N dias`, `Black Fraude?`, `"De" inflado?`), nota de 0 a 10 e atualização em tempo real (`pg_notify` + SSE).
- **Detalhe da oferta (`/oferta/[id]`)**: gráfico de histórico de 30 dias (separando dias normais de eventos promocionais), referência do **mesmo modelo em outras lojas** (código do fabricante com 5 travas), comparador de lojas, análise da IA e calor social.
- **Cupons (`/cupons`)** e **Calendário (`/calendario`)**: extração automática de cupons dos posts e acompanhamento dos principais períodos promocionais do ano (Liquidações de Janeiro, Semana do Consumidor, Prime Day, 11.11, Black Friday, 12.12 etc.).
- **Alvos (`/alvos`)** e **Modo decisão (`/war-room`)**: cada conta define seus Alvos (termos, exclusões, preço-alvo e teto por faixa) com marcações próprias (vigiar, descartar, soneca) e triagem rápida pelo teclado (`J`/`K`, `Enter`, `W`, `S`, `X`, `Cmd+K`).
- **Administração (`/admin`)**: painel de métricas e acessos, gestão de fontes (Telegram, comunidades, RSS, `__NEXT_DATA__`/JSON-LD, busca VTEX), saúde das lojas, fila da IA e cargos/permissões (incluindo acesso aberto de leitura para o cargo `Visitante`).
- **MCP + OAuth 2.1 (`/api/mcp` e `pnpm mcp`)**: servidor MCP que expõe busca, detalhes, cupons, Alvos e controles com as mesmas permissões e filtros de visão do site (autenticado por chave `Bearer gmp_...` ou OAuth 2.1 com PKCE S256).

## Rodar no seu PC (Windows)

O passo a passo completo, com Telegram, IA e solução de problemas, está em [docs/como-rodar.md](docs/como-rodar.md).

1. Tenha **Node 22+**, **pnpm** (`corepack enable`) e **PostgreSQL** rodando com o banco criado.
2. `pnpm install`
3. Copie `.env.example` para `.env` e preencha `DATABASE_URL`, `BETTER_AUTH_SECRET` e `BETTER_AUTH_URL`.
4. Aplique as migrações e gere o cliente Prisma:
   ```bash
   pnpm db:deploy
   pnpm db:travas
   ```
5. (Opcional) Crie ou promova a conta administradora: `pnpm admin:criar`.
6. Suba o site e o worker:
   - Tudo junto (dev com hot reload): `pnpm dev`
   - Ou em dois terminais (recomendado com Telegram ligado, para não reconectar a cada arquivo salvo): `pnpm dev:web` e `pnpm worker:run`
7. Abra `http://localhost:3333` (a porta vem de `PORT` no `.env`; se estiver ocupada, o app usa a próxima livre). Para abrir de outro aparelho na rede local, use `http://<IP deste PC>:3333`.

## Comandos principais

| Comando | O que faz |
| --- | --- |
| `pnpm dev` | Sobe site (`next dev`) e worker (`tsx watch`) juntos. |
| `pnpm dev:web` / `pnpm worker:run` | Sobe site e worker em terminais separados. |
| `pnpm test` | Roda toda a suíte Vitest (parser, Alvos, nota, histórico, modelos, coleta educada, segurança, MCP e UI). |
| `pnpm typecheck` / `pnpm lint` | Checa tipos TypeScript e regras ESLint. |
| `pnpm db:backup <rótulo>` | Faz dump completo (`pg_dump -Fc`) em `~/garimpo-backups` antes de mexer no banco. |
| `pnpm db:deploy` / `pnpm db:migrate` | Aplica migrações existentes ou cria nova migração em dev. |
| `pnpm db:travas` | Confere se todas as tabelas têm RLS ativado. |
| `pnpm telegram:login` | Login único somente leitura na conta do Telegram (gera `TELEGRAM_SESSION`). |
| `pnpm simular` | Insere 10 ofertas de exemplo na Vitrine (`pnpm simular --limpar` apaga). |
| `pnpm admin:criar` | Cria ou promove uma conta administradora. |
| `pnpm mcp` / `pnpm mcp:chave` | Roda o servidor MCP local por stdio ou cria chaves de acesso para `/api/mcp`. |
| `pnpm ml` | Conecta e testa a integração OAuth com a API oficial do Mercado Livre. |
| `pnpm produtos:ligar` / `pnpm modelos:medir` | Liga ofertas antigas aos anúncios pelo link (nível 1) e mede/grava códigos de modelo (nível 2). |
| `pnpm ia:insights` | Executa uma passada manual do job de insights da IA. |
| `pnpm fontes:debug` / `pnpm vitrines:debug` | Testa a leitura das comunidades e vitrines sem gravar no banco. |

## Como funciona por baixo

1. **Coleta e Escuta (`worker/collect`, `worker/ingest`)**: lê canais/grupos do Telegram em modo **somente leitura** (GramJS), comunidades (Pelando, Promobit, Gatry, Hardmob), vitrines e fontes configuráveis (RSS, JSON-LD/`__NEXT_DATA__`, VTEX).
2. **Parser BR (`worker/parse`)**: extrai preço total no cartão, parcelas, juros, Pix, frete, cupom e `price_basis` (`parcelado`, `cartao`, `avista` ou `unico`) sem inventar forma de pagamento.
3. **Verificação e histórico (`worker/verify`, `src/lib/historico.ts`, `src/lib/modelo.ts`)**: limpa rastreio, segue redirecionamentos, confere preço/estoque/foto na página da loja e grava `price_points`. Separa dias normais de períodos promocionais para calcular desconto real sem distorção.
4. **Nota única 0 a 10 (`src/lib/nota.ts`, `src/lib/nota-algoritmo.ts`)**: combina a nota do algoritmo (preço contra referência/histórico, confiança na loja e frete, excluindo sinais desconhecidos) com a segunda opinião da IA (`claude-cli`, `anthropic-api`, `agy` ou `ollama`) via **percentis na janela de 48 h**, com veto de teto `4,0` quando a IA recomenda evitar.
5. **Coleta educada e segurança (`worker/http/polite.ts`, `worker/http/rede.ts`, `src/lib/sessao.ts`, `src/lib/visao.ts`)**:
   - respeita `robots.txt`, enfileira 1 pedido a cada 5–10 s por domínio, faz cache em memória com limite de TTL/tamanho e pausa progressivamente (1 h → 6 h → 24 h) em `429`/`403`/`503`;
   - bloqueia SSRF conferindo protocolo, porta e DNS em cada redirecionamento;
   - isola os CLIs de IA em diretório vazio com ambiente mínimo e ferramentas bloqueadas;
   - filtra dados sensíveis (nomes de grupos do Telegram, análises/custos de IA) no servidor conforme as permissões do cargo.

## Documentação

- [DIARIO-DE-BORDO.md](DIARIO-DE-BORDO.md): histórico de sessões, medições reais e decisões tomadas.
- [CLAUDE.md](CLAUDE.md): regras de arquitetura, segurança e convenções do projeto.
- [docs/como-rodar.md](docs/como-rodar.md): guia passo a passo de configuração local.
- [docs/historico-proprio.md](docs/historico-proprio.md): níveis 1 e 2 de reconhecimento de produto e calendário de promoções.
- [docs/aprendizado-black-friday.md](docs/aprendizado-black-friday.md): estudo real sobre ~29,5 mil ofertas coletadas na Black Friday.
- [docs/mcp.md](docs/mcp.md): uso do servidor MCP local e remoto (OAuth 2.1).
- [docs/apis-lojas.md](docs/apis-lojas.md): integrações oficiais com Mercado Livre, AliExpress, Shopee e Amazon.
- [docs/deploy.md](docs/deploy.md): instruções de deploy (Vercel/Supabase + worker local).
- `design/`: telas de referência e tokens visuais (`design/tokens.md`).
