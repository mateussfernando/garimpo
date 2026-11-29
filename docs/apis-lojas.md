# APIs oficiais das lojas: o que existe e como cadastrar (29/11/2026)

Para que serve: conferir o preço e o estoque das ofertas pelos canais oficiais das lojas, onde a página não deixa.
O caso principal é o link de lista do afiliado no Mercado Livre (1 em 3 ofertas da Black Friday,
`docs/aprendizado-black-friday.md`).

Regra para todas: senha, chave e token **nunca no chat**. Você mesmo cola no `.env` deste PC.

## Resumo

| Loja | API oficial com preço | O que precisa | Situação |
| --- | --- | --- | --- |
| Mercado Livre | Sim: catálogo (`/products/search`, `/products/{id}/items`) e item (`/items/{id}`) | Aplicação aprovada no devcenter + OAuth da sua conta | **Falta aprovação.** O código já está pronto (`pnpm ml`) |
| AliExpress | Sim: `aliexpress.affiliate.productdetail.get` (preço em BRL, para o Brasil) | Conta de afiliado + app no Open Platform (app key e secret) | Cadastro a fazer |
| Shopee | Open API de afiliados (GraphQL), pelo que se sabe | Conta de afiliado Shopee + pedir acesso à Open API no portal | Não confirmado: o portal pede captcha para robô |
| Amazon | Creators API (`GetItems`, `SearchItems`). A PA-API 5 foi descontinuada | Conta de Associado + **10 vendas qualificadas em 30 dias** | Fora por enquanto |
| Magalu | Não para comprador ou afiliado: as APIs de preço e estoque são do vendedor (escopo `-seller`) | — | Sem caminho |
| KaBuM | Não precisa: a página já é lida pelo leitor próprio | — | Funciona |

## Mercado Livre: passo a passo

O que a documentação diz (developers.mercadolivre.com.br, "Autenticação e Autorização" e "Busca de itens"):
- Sem token a API nega tudo. A busca aberta por palavra (`/sites/MLB/search?q=`) não existe mais para quem não é
  vendedor; o que serve é a busca no **catálogo** (`/products/search?status=active&site_id=MLB&q=...`).
- O login é OAuth 2.0 com código de autorização e PKCE. O access token vale **6 h**. O refresh token é de **uso único**,
  vale **6 meses** e é trocado a cada renovação; o app guarda os dois no banco (`app_settings` "ml_token") e renova
  sozinho. O token também cai se você trocar a senha, revogar o app ou ficar 4 meses sem usar.
- Erro 429 = muitas chamadas; o app espera e tenta depois.

### 1. Pedir permissão para criar aplicações (uma vez)

1. Entre em https://developers.mercadolivre.com.br/devcenter com a sua conta **principal** do Mercado Livre (conta de
   colaborador não serve) e com os dados da conta validados.
2. Hoje aparece "No tenés permiso para crear aplicaciones". Então preencha o formulário que a página "Crie uma
   aplicação no Mercado Livre" indica: https://forms.gle/2Q39SStHLJNQLjuK9
3. No formulário, diga a verdade, sem inventar empresa. Sugestão: "uso pessoal; consultar preço e estoque de produtos do
   catálogo do Mercado Livre para comparar ofertas; só leitura, sem publicar, vender nem acessar dados de terceiros".
4. Espere a aprovação (a página fala em até 10 dias). Ela aparece no próprio devcenter.

### 2. Criar a aplicação (depois de aprovado)

No devcenter, **Criar nova aplicação**:
- **Nome:** Garimpo (uso pessoal). **Nome curto** e **descrição:** "Consulta de preço e estoque de produtos do catálogo,
  para uso pessoal".
- **URI de redirect:** `https://localhost/garimpo/ml`, exatamente assim. Não precisa existir página nesse endereço: você
  só copia o endereço da barra do navegador depois de autorizar.
- **PKCE:** ligado.
- **Escopos:** leitura (`read`) e acesso offline (`offline_access`, para renovar o token). **Sem escrita.**
- **Notificações/tópicos:** nenhum.
- **Permissões funcionais:** só as de leitura de itens, produtos e catálogo, se o formulário pedir. O resto desligado.

Ao salvar, o devcenter mostra o **App ID** e a **Secret Key**.

### 3. Colocar no `.env` (você mesmo)

```
ML_CLIENT_ID=<App ID>
ML_CLIENT_SECRET=<Secret Key>
ML_REDIRECT_URI=https://localhost/garimpo/ml
```

### 4. Conectar e testar

```
pnpm ml conectar
```
Abre o navegador na página de autorização do Mercado Livre. Autorize. O navegador vai para
`https://localhost/garimpo/ml?code=TG-...&state=...` e mostra erro de página, o que é normal. Copie o endereço inteiro
da barra e cole no terminal. O script troca o código pelo token e diz "Conectado como <seu apelido>".

```
pnpm ml testar "Vodka Smirnoff 998ml"
```
Mostra os produtos do catálogo e os anúncios do primeiro, com a resposta crua. O token não aparece. Com essa saída, o
próximo passo é ligar a API na conferência: as ofertas de lista do ML passam a buscar o produto pelo título no catálogo,
e o preço e o estoque vêm da API.

## AliExpress: o que cadastrar

Confirmado na referência oficial (openservice.aliexpress.com, grupo "AE-Affiliate"):
- `aliexpress.affiliate.productdetail.get`, com `product_ids`, `target_currency` (aceita BRL), `target_language` (PT) e
  `country` (devolve o preço com o imposto do país). Devolve `sale_price`, `target_sale_price`, `original_price`,
  `discount`, `promo_code_info` e outros campos.
- Também existem `aliexpress.affiliate.product.query` (busca por palavra), `aliexpress.affiliate.product.sku.detail.get`
  e `aliexpress.affiliate.product.shipping.get`.

Passos:
1. Conta de afiliado no AliExpress Portals (portals.aliexpress.com), para ter o `tracking_id`.
2. Em https://openservice.aliexpress.com, entre e cadastre-se como desenvolvedor afiliado. Depois, no **App Console**,
   crie um app da categoria de afiliados e espere a aprovação.
3. Copie o **App Key** e o **App Secret** para o `.env` (`ALI_APP_KEY`, `ALI_APP_SECRET`, `ALI_TRACKING_ID`).

A confirmar quando houver chave: o endereço do gateway e a forma de assinar a chamada (o SDK oficial usa `IopClient`
com app key e secret).

## Shopee: o que cadastrar (não confirmado)

O portal de afiliados (affiliate.shopee.com.br/open_api) mandou o navegador automático para um captcha. Captcha só
você resolve, então a documentação não foi lida.

Pelo que se sabe, e a conferir quando você entrar no portal: a Open API de afiliados é GraphQL, o acesso é pedido no
próprio portal de afiliados (menu Open API), devolve um AppID e um Secret, e a consulta de oferta de produto traz o
preço. Se você tiver conta de afiliado Shopee, entre no portal, peça o acesso à Open API e me diga o que aparece.

## Amazon

A PA-API 5 foi descontinuada e trocada pela **Creators API**, com `GetItems` (por ASIN) e `SearchItems`. A Amazon pede
conta de Associado no Brasil e **10 vendas qualificadas nos últimos 30 dias**. Até lá, vale o leitor da página, que já
confere as ofertas da Amazon.
