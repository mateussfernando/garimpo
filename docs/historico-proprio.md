# Fase 3: reconhecer o mesmo produto (02/12/2026)

Objetivo: dar um preço de referência a mais ofertas, sem IA e sem gasto, reconhecendo quando duas ofertas são o mesmo
produto. Em 02/12, 84% das ofertas chegavam à IA sem referência nenhuma, e o usuário não usa Alvos.

Três níveis, do mais seguro ao menos seguro. Só se usa o nível que tem certeza.

## Nível 1: o mesmo anúncio da loja (no ar desde 02/12)

- **Regra:** `anuncioDaLoja(url)` em `src/config/stores.ts`. Só vale para link direto de loja com leitor de ID próprio
  (ASIN da Amazon, número da KaBuM, MLB do Mercado Livre...). Encurtador, link de lista do afiliado e loja sem leitor de
  ID (onde o "ID" seria o caminho inteiro) não ligam.
- **Onde:** na conferência (`worker/verify/verify.ts`), assim que o link diz qual é o anúncio, antes de abrir a página.
  Também quando o robots.txt barra, a loja está pausada ou a abertura falha. O preço da oferta continua o do post e não
  entra no histórico; o histórico já conferido do anúncio passa a valer para ela (o D da nota e a IA), e a nota é refeita.
- **Ofertas antigas:** `pnpm produtos:ligar` só conta; `pnpm produtos:ligar --aplicar` liga. Aplicado em 02/12, com o
  backup `garimpoi-20261202-0532-antes-ligar-produtos.dump`:

| Medida | Resultado |
| --- | --- |
| Ofertas ligadas (60 dias) | 4.236, em 2.457 anúncios |
| Ganharam histórico conferido na hora | 1.410 |
| Notas refeitas (últimos 7 dias) | 2.386 |
| Por loja | Amazon 2.051 · Magalu 741 · Terabyte 582 · Shopee 490 · KaBuM 187 · Pichau 72 · Mercado Livre 68 · AliExpress 45 |
| Janela de 48 h ligada a produto | de 16% para 37% |
| Janela de 48 h com histórico de 30 dias para a IA | de 16% para 23% |

A nota do algoritmo ainda é rara (1.127 de 30.096 ofertas da semana): o D pede 4 dias ou mais com preço conferido.

**Limpeza a fazer (erro antigo, de 11/11):** 6 "produtos" foram criados de links que não eram de produto (live da
Shopee, página de erro do AliExpress) e juntam 61 ofertas diferentes. Exemplo: o produto 556 junta air fryer, TV e
patinete da Philco. A correção da época impediu novos, mas os antigos ficaram.

## Nível 2: o mesmo modelo do fabricante (medido, ainda não ligado)

- **Regra:** `codigoDoModelo(titulo)` em `src/lib/modelo.ts`, com testes. Vale um código com letras e números (5 a 20
  caracteres). Não vale:
  - medida (16GB, 240Hz, 256-bit, 13000Pa) e termo técnico (HDR10, HDR400, WiFi6, AX3000);
  - peça de dentro do produto: processador, placa de vídeo, chipset, sensor de mouse;
  - placa-mãe com nome de chipset (B550M-A, B760M-AYW: o mesmo nome em marcas e versões diferentes).

  Título de acessório, kit, combo com "+", refil ou usado não tem código. A marca fica anotada para achar conflito.
- **Números que mudam o produto:** `especificacoesBatem` exige que GB/TB, polegadas, ml/L e gramas batam.
- **Medição** (`pnpm modelos:medir`, 30 dias, 52.362 ofertas):

| Medida | Resultado |
| --- | --- |
| Ofertas com código | 13.670 (26%), em 2.585 códigos |
| Códigos em 2 ou mais lojas | 667 (8.767 ofertas) |
| Anúncio conhecido com mais de um código | 5%: sufixos como 24G411A e 24G411A-B (o grupo deixa de juntar; não junta errado) |
| Códigos com conflito (ficam de fora) | 50: marcas diferentes 4, números que não batem 29, preço conferido mais que o dobro 17 |
| Ofertas da semana que ganhariam preço conferido de outro anúncio | 2.281 |

- **Amostra para conferir no olho:** [amostra-nivel2.md](amostra-nivel2.md) (50 grupos sorteados, sempre os mesmos:
  `pnpm modelos:medir --amostra 50`). Na revisão de 02/12, 42 de uns 45 grupos estavam certos. Os erros viraram regra:
  placa-mãe por chipset, combo com "+", sensor de mouse. **Risco conhecido:** produto com brinde sem a palavra "kit"
  (PS5 com jogo incluso) cai no mesmo grupo do produto sozinho.
- **Para ligar:**
  1. guardar o código em cada oferta (coluna nova, migração pequena com backup);
  2. usar o grupo como referência só sem conflito e com preço plausível, perto do preço da oferta;
  3. mostrar de onde veio: "mesmo modelo em outra loja".

## Próximos passos

1. Ligar o nível 2, depois de o usuário conferir a amostra.
2. Limpar os 6 produtos antigos errados (desligar as 61 ofertas deles).
3. "Promoções anteriores": o menor preço postado do mesmo produto nos últimos 30 dias, para a IA e o Detalhe, separado
   do histórico conferido (preço de post é preço de promoção, não o preço normal).
