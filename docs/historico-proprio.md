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

## Nível 2 ligado na IA e no Detalhe (02/12); na nota, depois de uma semana

Decisão do usuário (02/12): ligar em duas etapas. Agora a referência entra como informação, para a IA e no Detalhe.
Por volta de 09/12, se não aparecer nada estranho, ela entra no D da nota do algoritmo.

- **Banco:** a coluna `offers.modelo`, com índice (migração `20261202060000_ofertas_modelo`, backup
  `garimpoi-20261202-0625-antes-ofertas-modelo.dump`). As ofertas novas nascem com ela (`worker/pipeline.ts`), a
  reclassificação refaz os últimos 7 dias, e `pnpm modelos:medir --gravar` cobriu as antigas (13.671 ofertas).
- **As 5 travas** (`referenciaDoModelo` em `src/lib/modelo.ts`, com testes):
  1. o grupo não pode ter marcas diferentes, e saem os anúncios cujos números não batem com os da oferta;
  2. são precisos pelo menos 2 preços conferidos de outros anúncios;
  3. cartão e Pix ficam separados (69% das ofertas não dizem qual dos dois é; essas valem contra qualquer um);
  4. o preço tem de ser plausível: entre a metade e 1,5 vez a mediana;
  5. a origem fica dita, com uma oferta de exemplo de um anúncio cujos preços entraram.
- **Leitura do banco:** `referenciasDoModelo` em `src/lib/modelo-db.ts` faz duas consultas para todas as ofertas, com
  janela de 30 dias. A Vitrine usa a versão guardada por 60 s.
- **IA:** `mesmoModeloOutrasLojas` no contexto (fora do hash, como o link de lista) e uma regra no prompt: comparar
  cartão com cartão e Pix com Pix, e ignorar se o exemplo parecer outra versão. Em 02/12, 160 das 3.000 ofertas da
  janela de 48 h ganharam essa referência (127 sem histórico próprio). Com alguma referência conferida, 27% da janela.
- **Detalhe:** no bloco "Histórico de preço", a parte "Mesmo modelo em outras lojas" mostra o menor e a mediana no
  cartão e no Pix, as lojas, o código e o exemplo para conferir.
- **Vitrine:** o filtro "Com histórico" (em "Mostrar só") mostra as ofertas com série do app, referência do Promobit ou
  mesmo modelo. Em 02/12, 194 dos 1.574 cards (101 pela série, 57 pelo Promobit, 47 pelo mesmo modelo).
- **Para a etapa 2 (nota):** usar a série dos outros anúncios no D (`worker/score/nota-oferta.ts`) quando a oferta não
  tem série própria, com o D puxado para o meio, como já se faz com a referência do Promobit.

## Nível 2: o mesmo modelo do fabricante (medição antes de ligar)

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

## Promoções no histórico (02/12)

Pedido do usuário: um preço muito baixo precisa ter o motivo à vista, e a Black Friday não pode baixar o "normal" usado
na nota o resto do ano. Em 02/12, **85% dos preços conferidos guardados eram de promoção** (11.11: 1.466; Black Friday
e Cyber Monday: 8.434; fora: 1.748), porque o app começou a gravar em 11/11.

- **Calendário** (`src/config/eventos.ts`, editável, com testes): Semana do Consumidor (10 a 16/03), Prime Day (2026:
  29/06 a 07/07, com o esquenta; o de 2027 entra quando a Amazon anunciar), 11.11 (10 a 12/11), Black Friday (da semana
  anterior até o dia depois da Cyber Monday: 20/11 a 01/12 em 2026; calculada para cada ano) e 12.12 (11 a 13/12).
  Datas no fuso de São Paulo.
- **Histórico e nota** (`src/lib/historico.ts`): cada dia leva a marca do evento. Com 4 ou mais dias fora de promoção,
  a mediana, o desconto real e a posição saem só deles. Sem isso, valem todos os dias, e, fora de promoção, o D da nota
  vale pela metade (puxado para o meio). O mínimo continua o da série toda, e o menor em promoção fica à parte.
- **Detalhe:** "Menor em promoção: R$ X (Black Friday, 24/11)", "Mediana fora de promoção" (quando há dias suficientes)
  ou o aviso de que a mediana inclui dias de promoção. No gráfico, os dias de promoção são anéis vazados, com o nome do
  evento no ponto e na tabela.
- **IA:** a primeira linha dos dados diz o período ("02/12/2026, fora de período de promoção; a última foi Black Friday
  (20/11 a 01/12); a próxima é 12.12, a partir de 11/12"), e `historicoPorPeriodo` separa o histórico (fora do hash).
  Em 02/12, 646 das 3.000 ofertas da janela tinham dias de promoção no histórico.
- **Notas refeitas em 02/12:** 799 de 30.115 ofertas da semana mudaram (317 subiram, 482 desceram; 11 pontos em média,
  numa escala de 0 a 100).

## Próximos passos

1. Nível 2 na nota (etapa 2), por volta de 09/12.
2. Limpar os 6 produtos antigos errados (desligar as 61 ofertas deles).
3. "Promoções anteriores": o menor preço postado do mesmo produto nos últimos 30 dias, para a IA e o Detalhe, separado
   do histórico conferido (preço de post é preço de promoção, não o preço normal).
