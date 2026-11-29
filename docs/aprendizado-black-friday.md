# O que a semana da Black Friday ensinou (21/11 a 28/11/2026)

Estudo de 29/11, feito no banco local (cópia do Supabase de 28/11). Cobre 29.511 ofertas de produto dos grupos do
Telegram, do Pelando, do Promobit, do Pechinchou e de outros sites. O pico foi em 27/11, com 13.671 ofertas.

Quase não há gabarito de quem usa o app: 0 👍/👎 e 35 cliques em Comprar. Por isso o estudo compara o **preço do post**,
relido do texto original, com o **preço que a loja mostrou** na conferência, e olha os casos que deram errado.

## 1. O problema maior: 1 em 3 ofertas não leva ao produto

| Para onde o link vai | Ofertas |
| --- | --- |
| `mercadolivre.com.br/social/<afiliado>` (lista do grupo) | 9.864 |
| `shopee.com.br/m/...` (página de campanha) | 1.845 |
| `m.aliexpress.com/p/...` | 533 |
| `r.amzlink.to/` (vitrine da Amazon) | 327 |

O link `meli.la` dos grupos cai na **lista do afiliado** no Mercado Livre, não no produto. O robots.txt do Mercado
Livre barra `/social/`, então o app não pode abrir essa lista, e o preço do post fica sem conferência. Foi o caso da
**Smirnoff a R$ 5** (27/11, 17:57): a oferta era real, mas durou minutos, e quem abria o link caía na lista do grupo
sem a promoção.

**Feito:** essas ofertas ganham um motivo próprio, "link de lista do afiliado (Mercado Livre)". A IA passa a receber
`linkDeLista` e fica mais cautelosa com elas.

**Falta:** a API oficial do Mercado Livre. Com ela dá para achar o produto pelo título e conferir o preço (seção 6).

## 2. Conferência que não conferia

- **"Leitura genérica" marcava como conferida sem ler preço.** Quando a página não mostra preço (Shopee, Mercado Livre e
  AliExpress montam a página em JavaScript), o leitor ficava com o preço do próprio post e a oferta virava
  "verificada". Foram 4.780 ofertas na semana com o selo de conferida, e esse preço ainda entrava no histórico
  (`price_points`) como se fosse da loja. **Corrigido:** sem preço na página, a oferta fica "não conferida" e nada
  entra no histórico.
- **O preço com cupom sumia.** No KaBuM, só 10% dos preços "batiam" com a loja. Os grupos não estavam errados: o post
  anuncia o preço **com cupom no Pix** (R$ 1.020 com SAVINHO15 = Pix de R$ 1.199,99 menos 15%). A conferência trocava
  esse preço pelo do cartão sem cupom (R$ 1.333), e ele sumia do card e da IA. **Corrigido:** quando a loja está mais
  cara que o post, o preço anunciado fica em `offers.extra.anunciadoCents` e vai para a IA como
  `precoAnunciadoNoPostCents`.
- **Promobit:** 577 ofertas paravam em `promobit.com.br/Redirect/to/<id>` e viravam "loja fora da lista (suspeito)",
  fora da Vitrine principal. A página traz a loja no script (`l = '<url>'`), e o robots.txt do Promobit deixa abrir.
  **Corrigido** em `LINK_NA_PAGINA` (`src/config/stores.ts`).

## 3. Os grupos de promoção: quem acerta o preço

Medida: o preço do post bate (com até 3% de diferença), ou a loja está mais barata, na conferência.

| Recorte | Bate |
| --- | --- |
| Tudo o que foi conferido (7.262) | 74% |
| Post **sem** cupom | 93% |
| Post **com** cupom | 63% (a loja mostra o preço sem o cupom) |
| Conferido em até 5 min | 67% (a maioria é cupom do KaBuM) |

Olhando só posts **sem cupom** conferidos em até 1 h, os grupos ficam quase todos entre 88% e 100%:

| Fonte | n | Bate |
| --- | --- | --- |
| Pelando | 172 | 76% |
| PROMOÇÕES GERAIS - TJGAMING | 156 | 83% |
| Ofertas Benevides | 164 | 88% |
| MM PROMO - Hardware e PC Gamer | 114 | 89% |
| NERD OFERTAS | 138 | 90% |
| Poison indicações e promoções | 106 | 92% |
| IURI INDICA, Talk PC, Grupaço Escolha Segura | ~90–137 | 95% |
| PEPERAIO, Canaltech, Pechinchou, Mundo Conectado, Adrenaline | 41–302 | 97–99% |
| MELHOR ESCOLHA | 96 | 100% |

**Conclusão:** quase toda a diferença entre os grupos que aparecia na conta crua vinha do cupom e da lista do Mercado
Livre, não de grupo mentiroso. O que separa os grupos de verdade é **quanto do que postam dá para conferir**. No Leo
Indica, 95% dos links são lista do ML; no lobão, 72%; no Grupaço Escolha Segura, 11%.

**Decisão sugerida (não implementada):** não dar peso ao grupo na nota por enquanto, porque as amostras são pequenas
e a diferença é pequena. Mostrar a taxa de acerto e a parte "conferível" de cada fonte na tela Fontes, e medir de novo
no próximo grande evento.

## 4. A análise da IA

- **Smirnoff a R$ 5, R$ 1 e R$ 0,80:** a IA deu "excelente 90 a 96" com confiança média ("quase doação"). Era uma
  estimativa dela, sem conferência, num link de lista. Horas depois, a mesma vodka a R$ 12 levou "fraca 12".
- **"Evitar" por motivo errado:**
  - "loja desconhecida" lido como golpe (o AIO 360 do KaBuM);
  - "esgotado" que não estava esgotado (a análise vale para todas as cópias do mesmo produto, e uma delas tinha
    esgotado);
  - cupom do KaBuM julgado pelo preço sem cupom (a RTX 5070 Ti a R$ 7.829 com cupom levou "fraca 35").
- A IA quase não sai do meio: 9.965 das 27.794 análises da semana foram "ok, confiança baixa".

**Feito:** regras novas no prompt (`worker/ai/analises.ts`):
- preço mais de 60% abaixo do normal, sem conferência, tem no máximo "ok" com confiança baixa e o resumo manda
  "confira agora";
- nunca "excelente" para um preço não conferido que só a estimativa da IA sustenta;
- `linkDeLista` limita a confiança a "média";
- preço com cupom é julgado pelo preço anunciado, se o cupom for plausível (até 35% abaixo do Pix);
- "desconhecida" quer dizer que o app ainda não identificou a loja, não que ela é suspeita;
- esgotado tem "fraca", e "evitar" fica para preço inflado, golpe ou loja duvidosa.

As entradas novas ficam fora do hash: as análises antigas não são refeitas de uma vez.

**Teste nos casos reais** (Haiku, `claude -p`, 16 ofertas):

| Caso | Antes | Depois |
| --- | --- | --- |
| Smirnoff R$ 5 (lista ML) | excelente 96 | fraca 15, "quase certo erro ou isca: confira agora" |
| Smirnoff Ice R$ 1 / R$ 0,80 | excelente 93 / 90 | fraca 8 |
| Smirnoff 1,75 L R$ 56,90 (lista ML) | boa 82 | ok 50 |
| KaBuM RTX 5070 Ti R$ 7.829 com cupom | fraca 35 | boa 70 |
| KaBuM RX 9050 R$ 1.529 com cupom | evitar 15 ("esgotado") | excelente 85 |
| KaBuM monitor R$ 1.020 com cupom | boa 70 | boa 80 |
| AIO 360 ("loja desconhecida") | evitar 12 | ok 58 |
| Core Ultra 5 esgotado de verdade | evitar 10 | fraca 12 |
| Controles: excelentes conferidos da Amazon | excelente 82–88 | excelente 84, boa 70, ok 50* |

\* O último recebeu, no teste, o preço do post mesmo com a loja **mais barata** que ele. A conferência agora só guarda
o preço anunciado quando a loja está mais cara.

## 4b. Modelo maior ou mais esforço? (teste de 29/11)

Os mesmos 16 casos, já com o prompt novo, em 5 configurações do `claude -p` (`AI_MODEL` e `AI_EFFORT` no ambiente):

| Configuração | Certos | Tempo (2 chamadas) | Custo equivalente na API |
| --- | --- | --- | --- |
| Haiku 5.5, esforço baixo | 15/16 | 56 s | US$ 0,0074 |
| Haiku 5.5, padrão (medium, o de hoje) | 14/16 | 65 s | US$ 0,0074 |
| Haiku 5.5, esforço alto | 14/16 | 134 s | US$ 0,0157 |
| Sonnet 5.5, esforço baixo | 14/16 | 33 s | US$ 0,0712 |
| Sonnet 5.5, esforço médio | 14/16 | 36 s | US$ 0,0495 |

Os casos ruins (Smirnoff, cupons do KaBuM, esgotado, AIO) saíram certos em **todas** as configurações. Os "erros" são
os controles, onde a nota antiga era discutível: um desodorante a R$ 12,90, só 8% abaixo da mediana, tinha levado
"excelente", e todos os modelos agora dão "ok".

**Conclusão:** o que mudou a qualidade foram os dados e as regras do prompt, não o modelo. Mais esforço no Haiku
dobra o tempo e o gasto sem ganho. O Sonnet é mais rápido, mas sai 7 a 10 vezes mais caro. No pico de 27/11 foram
1.320 chamadas, o equivalente a US$ 3,70 no Haiku e de ~US$ 25 a 35 no Sonnet. Pelo `claude -p`, isso sai da janela de
5 h e do limite semanal da assinatura do usuário, a mesma que ele usa no Claude Code.

**Decisão sugerida:** continuar no Haiku 5.5 com o esforço padrão. Se um dia valer um modelo maior, que seja só no
radar (uma chamada a cada 15 min), não na análise de cada oferta. Os botões ficam prontos: `AI_MODEL` e `AI_EFFORT`
no `.env`.

## 5. O que fica sugerido para a nota (não implementado)

- **Validade das ofertas sem conferência:** oferta de lista do ML ou relâmpago perde valor em horas. A nota poderia
  cair com a idade quando o preço não foi conferido. Pede decisão: muda a régua da nota.
- **Mostrar o preço com cupom no card:** "R$ 1.020 com o cupom SAVINHO15" ao lado do preço da loja. Hoje vai só para
  a IA.
- **Gabarito:** sem 👍/👎 não há como calibrar os pesos (`pnpm notas:calibrar`, Fase 4). Vale marcar algumas
  ofertas por semana.

## 6. Próximos passos de fonte de preço

- **API do Mercado Livre** (o usuário cria a aplicação em developers.mercadolivre.com.br). Com o token, buscar o
  produto pelo título (o link de lista não diz qual é) e ler o preço e o estoque pela API oficial, sem raspar página.
  Resolve 1 em 3 ofertas da semana.
- **Outras lojas com API ou feed oficial**, para conferir as páginas em JavaScript: Shopee (programa de afiliados,
  1.845 links de campanha) e AliExpress (API de afiliados). Também Magalu, Amazon (Product Advertising API, que pede
  conta de associado com vendas) e KaBuM, que já tem leitor próprio.
