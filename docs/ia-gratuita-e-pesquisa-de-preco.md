# FreeLLM na nota e pesquisa de preço na internet (02/12/2026)

## Plano combinado (02/12)

Decisões do usuário: não religar os Alvos (ele não tem Alvos); a referência de preço vem do histórico e da pesquisa
com IA; pesquisa de preço só nas ofertas que valem a pena e por um botão. O FreeLLM foi adiado ("agora não é o
momento"): o código ficou pronto e testado na branch `freellm`, fora da main.

1. **FreeLLM na nota: adiado (02/12).** Na branch `freellm` (commit `3154558`): provedor `freellm` (sem biblioteca
   nova), só na análise (`AI_ANALISE=freellm`, desligado por padrão; sem cota grátis, volta ao Claude/agy), teste de
   qualidade `pnpm ia:avaliar` (casos fixos, 3 vezes cada, Haiku × modelos grátis) e 13 testes automáticos. Para
   retomar: juntar a branch, instalar o FreeLLMAPI (passo a passo abaixo), rodar o teste e, se passar, escolher 2 ou 3
   modelos e guardar o modelo em cada análise (migração pequena, com o ok do usuário).
2. **Pesquisa de preço com IA.** Botão no Detalhe e automática só nas ofertas de nota alta, com limite por dia e
   guardada por produto; `claude -p` só com WebSearch, formato plano, URL da loja conferida pelo leitor do worker.
3. **Histórico próprio mais fundo.** Mais ofertas ligadas a um produto (hoje 16%) e o menor preço visto em outras
   ofertas e lojas.
4. **A IA estima, o código calcula a nota.** Vale com qualquer modelo; vira prioridade se o FreeLLM voltar e os modelos
   grátis variarem muito.

Pesquisas que não entram: `market-price-tracker` (mercado financeiro: cripto, ações, câmbio) e `product-price-monitor`
(receita para o agente Hermes, sem fonte de histórico; dele ficam as regras: item exato, preço total, nunca sobrescrever
o último preço bom com uma falha, alerta sem repetir).

Análise de possibilidades pedida pelo usuário. **Nada implementado.** Divisão pedida por ele:
- a **análise de cada oferta** (veredito e nota da IA, volume alto) passa para modelos grátis, pelo FreeLLMAPI;
- a **pesquisa de preço** (histórico e preço em outras lojas, buscando na internet) fica com o Claude da conta dele.

## Antes de tudo: falta referência de preço

Medido no banco local em 02/12 (`docs/aprendizado-black-friday.md` tem a semana anterior):
- 84% das ofertas chegam à IA sem nenhum preço de referência, e 59% dos resumos dizem "estimativa": a IA julga de memória.
- O motivo principal: **não há Alvo do sistema ligado**. A conta admin ativa (id 5) tem os 10 Alvos desligados, então
  nenhuma oferta ganha faixa nem mediana de mercado desde pelo menos 22/11. A decisão de religar está pendente desde 23/11.
- O mesmo produto, com o mesmo preço, analisado de novo varia em média 17 pontos, e o veredito muda em 60% dos casos.

Trocar o modelo ou dar internet não resolve isso. Religar os Alvos e usar mais o histórico próprio vêm primeiro.

## 1. FreeLLMAPI na análise de cada oferta

**O que é** ([github.com/tashfeenahmed/freellmapi](https://github.com/tashfeenahmed/freellmapi), licença MIT):
- Programa que roda neste PC (app para Windows, Docker ou `npx freellmapi`), com painel em `http://localhost:3001`.
- Expõe um endereço no padrão da OpenAI (`http://localhost:3001/v1`) e reparte os pedidos entre os planos grátis de
  vários provedores (Google AI Studio, Groq, Cerebras, OpenRouter e outros). Quando um dá limite (429), passa para o próximo.
- Você cria uma chave grátis em cada provedor e cola no painel dele (as chaves ficam cifradas no banco dele). O app usa
  um token só (`freellmapi-...`).
- O pedido pode dizer o modelo exato ou `auto` / `auto:fast` / `auto:smart`. A resposta diz quem respondeu (cabeçalho
  `X-Routed-Via`). Repassa `response_format`, mas o README não garante JSON Schema em todos os modelos.
- O próprio projeto avisa: é para uso pessoal, sem garantia, e os termos de cada provedor continuam valendo.

**Dá conta do volume?** Na semana da Black Friday foram 3.174 chamadas do Haiku (lotes de 12 ofertas, ~4.200 tokens de
entrada cada) e 1.320 no pico de 27/11. Isso dá ~2,5 milhões de tokens num dia normal e ~7 milhões no pico. Um
provedor grátis sozinho não aguenta o pico (o Groq, por exemplo, dá ~500 mil tokens por dia em alguns modelos); somando
3 ou 4, aguenta o dia normal. No pico, o que faltar volta para o Claude ou o agy, como hoje.

**O risco principal: cada modelo tem a sua régua.** Com o `auto`, cada lote pode cair num modelo diferente, e a nota
usa a posição entre as análises de 48 h. Um modelo mais duro puxaria a nota das ofertas que caíram nele. Hoje já
acontece com o Haiku e o agy juntos, sem registro de quem fez cada análise. Por isso:
1. registrar o modelo em cada análise (`offer_analyses` e `nota_registro` ganham a coluna `modelo`, migração que só acrescenta);
2. fixar 2 ou 3 modelos aprovados num teste, em vez de deixar o `auto` escolher entre centenas;
3. a IA passa a **estimar e apontar riscos**, e o código calcula a nota (abaixo): o mesmo dado dá a mesma nota em qualquer modelo.

**IA estima, código pontua.** Hoje a IA inventa a nota de 0 a 100. A proposta é que ela devolva o preço típico
estimado do produto, a confiança dessa estimativa e uma lista fixa de riscos (preço não conferido, link de lista,
preço "de" inflado, marca desconhecida, esgotado, com juros). O código calcula a nota a partir disso e das referências
reais. Segue a regra "determinístico primeiro" e permite conferir depois se a estimativa bateu com o histórico.

**Teste antes de trocar** (`pnpm ia:avaliar`, pronto na branch `freellm` com 8 casos reais; dá para ampliar): cada caso
3 vezes, no Haiku e em cada modelo grátis candidato. Mede acerto e variação. Só entram os modelos que empatarem com o Haiku.

**Travas que continuam:** o modelo grátis não recebe ferramentas (não tem como agir por um post malicioso); o prompt
leva só dados públicos da oferta (nunca nome de grupo nem Alvo de usuário); toda chamada passa por `worker/ai/budget.ts`.
Alguns planos grátis podem usar o que recebem para treinar modelos: para ofertas públicas, aceitável. Uma conta por
provedor (várias contas para somar cota fere os termos).

### Como instalar e ligar (Windows), para quando o FreeLLM voltar

Os passos 1 a 6 valem em qualquer momento; os passos 7 e 8 usam o código da branch `freellm` (juntar à main antes).

1. **Instale o app.** Pela Microsoft Store: https://apps.microsoft.com/detail/9PBN6G8K2B7F (assinado, atualiza sozinho).
   Outra opção: `FreeLLMAPI-Setup-<versão>.exe` em https://github.com/tashfeenahmed/freellmapi/releases/latest (sem
   assinatura: o Windows pede "Mais informações → Executar assim mesmo"). Não use o `curl ... | bash` do site: é para
   Linux/Mac e precisa de Docker.
2. **Não libere para a rede.** Se o app oferecer acesso pela rede (LAN), deixe desligado. O Garimpo só aceita o
   roteador deste PC.
3. **Crie as chaves grátis**, uma conta por provedor (várias contas para somar cota ferem os termos):
   - Google AI Studio (Gemini): https://aistudio.google.com/apikey
   - Groq: https://console.groq.com/keys
   - Cerebras: https://cloud.cerebras.ai (menu API Keys)
   - OpenRouter: https://openrouter.ai/keys
4. **Cole cada chave no painel do FreeLLMAPI:** ícone na bandeja → Open Dashboard → página **Keys** (no app de Windows,
   o painel abre em `http://127.0.0.1:31415`).
5. **Copie o token do roteador:** ícone na bandeja → **Copy Key** (começa com `freellmapi-`).
6. **No `.env` do Garimpo, você mesmo (nunca no chat):**
   ```
   FREELLM_URL=http://localhost:3001/v1
   FREELLM_API_KEY=freellmapi-...
   ```
   Use o endereço da API que o painel mostrar (no Docker é `http://localhost:3001/v1`). Tem de ser `localhost` ou
   `127.0.0.1`: outro endereço é recusado.
7. **Rode o teste de qualidade** (com a IA do Garimpo em "Continuar", ou com `--mesmo-pausada`):
   ```
   pnpm ia:avaliar claude freellm --vezes 3
   ```
   Para cada provedor, mostra o acerto nos 8 casos, a variação de nota entre as rodadas e os modelos grátis que responderam.
8. **Só se passar:** `AI_ANALISE=freellm` no `.env` e reiniciar o worker. Para fixar um modelo do catálogo:
   `FREELLM_MODEL=<id>` (ex.: `gemini-2.5-flash`), ou `pnpm ia:avaliar freellm --modelo <id>` para testar antes.

**Código pronto na branch `freellm` (fora da main desde 02/12):**
- `worker/ai/providers/freellm.ts`: só `fetch` e `zod` (nenhuma biblioteca nova); só fala com o roteador deste PC; pede
  JSON Schema e, se o modelo não aceitar, tenta em modo JSON com o esquema nas regras; temperatura 0; um 429 tira o
  FreeLLM da escolha até o Retry-After (15 min sem ele); o modelo que respondeu (`X-Routed-Via`) vai para `ai_usage`.
- `AI_ANALISE=freellm` (desligado por padrão): só a análise de cada oferta, com 3 pistas; sem token ou sem cota, volta à
  escolha da tela. O freio da janela de 5 h agora vale só para as pistas do Claude.
- `pnpm ia:avaliar`: os casos de `worker/ai/avaliacao.ts`, N rodadas por provedor, sem gravar análise.
- Falta, com o ok do usuário: guardar o modelo em cada análise (`offer_analyses` e `nota_registro`, migração pequena).

## 2. Pesquisa de preço na internet com o Claude

**Onde existe histórico de preço de verdade:**

| Fonte | O que dá | Situação |
| --- | --- | --- |
| Histórico próprio (`price_points`) | Série de preços que o app grava desde 22/11 | Já usado; melhora sozinho com o tempo |
| Promobit | Menor e maior preço na página da oferta (`referencePrices`) | Já lido, mas só nas ofertas que vêm do Promobit (56 de 5.631 em 48 h) |
| Keepa (Amazon, domínio 12 = .com.br) | Histórico completo da Amazon | API paga (a partir de ~€49/mês, segundo terceiros); sem plano grátis |
| API do Mercado Livre / AliExpress | Preço atual (não histórico) | ML esperando aprovação; AliExpress em cadastro |
| SerpApi (Google Product) | Faixa de preço e histórico do Google | 250 buscas grátis/mês; suporte ao Brasil não confirmado; raspagem do Google por terceiros |
| Gemini com busca do Google | Resposta com busca | Plano grátis com limite, mas exige mostrar as "sugestões de busca" do Google na tela |
| JáCotei, Zoom, Buscapé | Histórico completo | **Proibido**: os termos vedam ler por código (decisão de 23/11) |

**Opção A (recomendada): o Claude pesquisa, com travas.** Uma tarefa nova do worker, "pesquisa de preço":
- **Quem é pesquisado:** só o que vale a pena: Alvo atingido de alguém, nota alta ou o botão "Pesquisar preço" no
  Detalhe (o site só avisa o worker por pg_notify, como o "Chamar IA agora"). Com limite por dia (ex.: 30) e
  guardada por produto por 24 a 72 h.
- **Como:** `claude -p` com o Haiku da assinatura, só com `WebSearch` e com `WebFetch` restrito por regra de permissão
  aos domínios das lojas de `config/stores.ts` mais Promobit e Pelando (`WebFetch(domain:...)`); JáCotei, Zoom e Buscapé
  negados. Mesmo ambiente mínimo de hoje. Entra só título, preço e loja, nunca o texto do post (menos chance de um post
  dar ordens à IA). O WebSearch não tem bloqueio fixo por domínio: a resposta lista as fontes e o código descarta as proibidas.
- **O que volta (JSON):** menor preço encontrado (valor, loja, data, link), preços atuais em outras lojas, preço típico,
  conclusão, confiança e as fontes.
- **Onde aparece:** tabela nova `pesquisas_preco` (com RLS), bloco "Pesquisa de preço" no Detalhe com os links, e a
  análise da nota passa a receber esse preço como referência.
- **Custo:** a busca traz muito texto, então cada pesquisa gasta bem mais da janela de 5 h do que uma análise comum.
  Respeita o freio de 85% e o botão Pausar. Medir no primeiro teste.

**Testado em 02/12 (monitor Dell SE2726HG, R$ 1.099 na Amazon), com `claude -p` e o Haiku da assinatura:**

| Tentativa | Ferramentas | Resultado | Tempo | Custo equivalente na API |
| --- | --- | --- | --- | --- |
| 1 | WebSearch + WebFetch só nos domínios das lojas | 2 buscas, já com JáCotei, Zoom e Buscapé em `blocked_domains`; as páginas de fora da lista (dell.com, site de notícia) foram negadas. Errou o formato 4 vezes e entregou um JSON vazio ("Teste") | 49 s | US$ 0,032 |
| 2 | Só WebSearch, formato plano | 2 buscas, JSON válido: preço típico R$ 1.099 (12% abaixo de R$ 1.249 na Amazon), cupom de R$ 825,24 citado por notícias de 1 dia (não confirmado), menor recente de R$ 699 segundo um rastreador e contradito por outro (mínimo de R$ 999), confiança baixa e 7 fontes | 22 s | US$ 0,027 |

A trava de domínio funciona: abrir `example.com` com a lista só da KaBuM foi negado. A janela de 5 h mostrou 26% antes e
depois. **Decisão (02/12): só WebSearch.** A IA não abre páginas; a URL da loja que ela achar é conferida pelo leitor
educado do worker. Formato plano, com tamanho máximo na conclusão, e resposta vazia ou de enfeite vira erro.

**Opção B: busca feita pelo código.** O worker consulta uma API de busca (Tavily: 1.000 créditos grátis por mês;
Brave: ~US$ 5 de crédito mensal), filtra os domínios e entrega os trechos à IA, que continua sem internet. Mais
previsível e dentro das regras, mas precisa de mais uma chave e de mais código. Vale se a opção A gastar demais.

**Teste sem código, já:** no Claude Desktop ou no Claude Code com o MCP do Garimpo ligado, pedir "pesquise o histórico
de preço da oferta X": o Claude lê a oferta e busca na web. Serve para ver se a pesquisa ajuda antes de construir.

## 3. Skills, plugins e conectores

- **Skills do usuário:** nenhuma sobre preço.
- **Diretório de plugins:** Canopy (dados da Amazon: preço e ofertas; não confirmado se cobre a .com.br); Bright Data
  (tem uma skill de comparação de preço, mas funciona furando proteção anti-robô e captcha: contra a coleta educada,
  descartado); Diffbot (busca e extração na web, pago).
- **Conectores MCP:** Tavily (busca, extração e pesquisa), que serve no Claude do chat e também no `claude -p` do
  worker (`--mcp-config`).
- **Bibliotecas:** nenhuma é necessária. O FreeLLMAPI fala o padrão da OpenAI (basta `fetch`), e a busca vem do
  próprio Claude Code ou de uma API REST. Raspadores como Firecrawl, Crawl4AI e browser-use ficam de fora pela mesma
  regra da coleta educada.

## 4. O que muda nas regras do projeto (decisões do usuário)

- **"A IA do app continua sem internet" (23/11):** passaria a valer só para a nota; a pesquisa de preço teria internet,
  com as travas acima.
- **JáCotei, Zoom e Buscapé:** continuam proibidos.
- **Claude só Haiku:** a pesquisa também seria no Haiku.
- **Testes das travas** (`worker/ai/providers/travas.test.ts`): ganham o caso da pesquisa (só WebSearch e WebFetch por domínio).

## Ordem sugerida

1. Religar os Alvos do sistema (5 minutos; o maior efeito na referência).
2. FreeLLM na nota: o usuário instala e cria as chaves; o código ganha o provedor, o registro do modelo e o teste de qualidade.
3. "IA estima, código pontua".
4. Pesquisa de preço com o Claude, começando com poucas ofertas por dia.

## Fontes

- FreeLLMAPI: [repositório](https://github.com/tashfeenahmed/freellmapi), [README](https://raw.githubusercontent.com/tashfeenahmed/freellmapi/HEAD/README.md)
- Planos grátis de LLM: [OpenRouter, comparação 2026](https://openrouter.ai/blog/tutorials/free-llm-apis-compared/), [limites testados (dev.to)](https://dev.to/tokenmixai/12-free-llm-apis-you-can-use-right-now-no-credit-card-real-limits-tested-13f8)
- Permissões do Claude Code (`WebFetch(domain:...)`): [docs](https://code.claude.com/docs/en/permissions)
- APIs de busca: [Tavily x Brave x Exa (dev.to)](https://dev.to/build996/tavily-vs-brave-vs-exa-free-search-apis-for-ai-agents-59m1), [comparação de APIs grátis](https://parallel.ai/articles/best-free-web-search-api.md)
- SerpApi: [Google Product API](https://serpapi.com/google-product-api)
- Busca do Google no Gemini: [cota grátis (fórum do Google)](https://discuss.ai.google.dev/t/grounding-free-quota-clarifying-2026-rules-for-gemini-2-5-flash-paid-tier-1/144593)
- Keepa: [preços (terceiros)](https://revenuegeeks.com/keepa-pricing/)
