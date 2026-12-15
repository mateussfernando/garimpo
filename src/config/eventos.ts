// Calendário de promoções (pedido do usuário, 02/12): os períodos em que os preços caem ao longo do ano. O histórico
// marca esses dias, o desconto real da nota compara o preço com a mediana FORA deles (a Black Friday não pode baixar o
// "normal" de janeiro) e a IA sabe em que período estamos. Datas no fuso de São Paulo (AAAA-MM-DD), início e fim inclusive.
// Os períodos pegam um dia antes e um depois do dia oficial: as lojas começam e terminam em horas diferentes.
// A lista e o foco de cada evento vêm da tabela do usuário (02/12). Para mudar uma data, mexa aqui; o Prime Day só entra
// depois de a Amazon anunciar.

export type Evento = {
  slug: string;
  nome: string;
  inicio: string;
  fim: string;
  /** O que mais costuma baixar (da tabela do usuário). */
  foco: string;
};

const MS_DIA = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const somaDias = (dia: string, n: number) => iso(new Date(Date.parse(`${dia}T12:00:00Z`) + n * MS_DIA));
const dm = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

/** Black Friday: a sexta-feira depois da quarta quinta-feira de novembro (27/11 em 2026). */
export function blackFriday(ano: number): string {
  const primeiro = new Date(Date.UTC(ano, 10, 1, 12));
  const primeiraQuinta = 1 + ((4 - primeiro.getUTCDay() + 7) % 7);
  return iso(new Date(Date.UTC(ano, 10, primeiraQuinta + 21 + 1, 12)));
}

/** Dia dos Pais no Brasil: o segundo domingo de agosto (09/08 em 2026). */
export function diaDosPais(ano: number): string {
  const primeiro = new Date(Date.UTC(ano, 7, 1, 12));
  const primeiroDomingo = 1 + ((7 - primeiro.getUTCDay()) % 7);
  return iso(new Date(Date.UTC(ano, 7, primeiroDomingo + 7, 12)));
}

const DATA_DUPLA = "data dupla: forte em Shopee, AliExpress e Mercado Livre, com cupons e frete grátis nos aplicativos";

function doAno(ano: number): Evento[] {
  const bf = blackFriday(ano);
  const pais = diaDosPais(ano);
  return [
    { slug: "liquidacao-janeiro", nome: "Liquidações de Janeiro", inicio: `${ano}-01-01`, fim: `${ano}-01-15`, foco: "queima de estoque pós-Natal: eletrodomésticos, móveis e moda" },
    { slug: "consumidor", nome: "Semana do Consumidor", inicio: `${ano}-03-10`, fim: `${ano}-03-16`, foco: "a \"Black Friday do 1º semestre\": ofertas gerais em todo o varejo online" },
    { slug: "8-8", nome: "8.8", inicio: `${ano}-08-07`, fim: `${ano}-08-09`, foco: DATA_DUPLA },
    { slug: "dia-dos-pais", nome: "Dia dos Pais", inicio: somaDias(pais, -7), fim: pais, foco: "perfumaria, moda, ferramentas, eletrônicos e presentes" },
    { slug: "semana-do-brasil", nome: "Semana do Brasil", inicio: `${ano}-09-03`, fim: `${ano}-09-09`, foco: "campanha nacional, com descontos em várias categorias, nas lojas físicas e online" },
    { slug: "9-9", nome: "9.9", inicio: `${ano}-09-08`, fim: `${ano}-09-10`, foco: DATA_DUPLA },
    { slug: "dia-das-criancas", nome: "Dia das Crianças", inicio: `${ano}-10-05`, fim: `${ano}-10-12`, foco: "brinquedos, games, consoles e eletrônicos infantis" },
    { slug: "10-10", nome: "10.10", inicio: `${ano}-10-09`, fim: `${ano}-10-11`, foco: DATA_DUPLA },
    { slug: "11-11", nome: "11.11", inicio: `${ano}-11-10`, fim: `${ano}-11-12`, foco: "Dia dos Solteiros, a data dupla mais forte (AliExpress, Shopee e Mercado Livre)" },
    // A semana da Black Friday até a Cyber Monday (3 dias depois), mais um dia: em 2026, de 20/11 a 01/12.
    {
      slug: "black-friday",
      nome: "Black Friday",
      inicio: somaDias(bf, -7),
      fim: somaDias(bf, 4),
      foco: `o maior evento do ano, em todas as categorias; a Cyber Monday (${dm(somaDias(bf, 3))}) puxa tecnologia, games e software`,
    },
    { slug: "12-12", nome: "12.12", inicio: `${ano}-12-11`, fim: `${ano}-12-13`, foco: DATA_DUPLA },
    { slug: "saldoes-fim-de-ano", nome: "Saldões de fim de ano", inicio: `${ano}-12-26`, fim: `${ano}-12-31`, foco: "Boxing Day: liquidação de itens sazonais e troca de coleção" },
  ];
}

/** Prime Day da Amazon: muda todo ano. 2026: 1 a 7/07, com esquenta desde 29/06 (anúncio da Amazon, junho de 2026). */
const PRIME_DAY: Evento[] = [
  { slug: "prime-day", nome: "Prime Day", inicio: "2026-06-29", fim: "2026-07-07", foco: "só para assinantes Prime: eletrônicos, dispositivos Amazon, livros e casa" },
];

export const EVENTOS: Evento[] = [...[2025, 2026, 2027, 2028].flatMap(doAno), ...PRIME_DAY].sort((a, b) => a.inicio.localeCompare(b.inicio) || a.fim.localeCompare(b.fim));

// Um formatador só: o histórico chama diaSP para cada preço guardado de cada card da Vitrine.
const FORMATO_SP = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" });

/** O dia (AAAA-MM-DD) em São Paulo de um instante; um texto AAAA-MM-DD passa como está. */
export function diaSP(t: number | Date | string): string {
  if (typeof t === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  return FORMATO_SP.format(new Date(t));
}

/** O evento de promoção daquele dia, ou null. Dois ao mesmo tempo (Dia das Crianças e 10.10): vale o que começou antes. */
export function eventoDoDia(t: number | Date | string): Evento | null {
  const d = diaSP(t);
  return EVENTOS.find((e) => e.inicio <= d && d <= e.fim) ?? null;
}

/** Para a IA: o dia de hoje e o período ("durante a Black Friday", ou fora de promoção com a última e a próxima). */
export function descreverPeriodo(t: number | Date): string {
  const d = diaSP(t);
  const hoje = `${dm(d)}/${d.slice(0, 4)}`;
  const agora = eventoDoDia(d);
  if (agora) return `${hoje}, durante ${agora.nome} (${dm(agora.inicio)} a ${dm(agora.fim)}; foco: ${agora.foco})`;
  const antes = [...EVENTOS].reverse().find((e) => e.fim < d);
  const depois = EVENTOS.find((e) => e.inicio > d);
  return [
    `${hoje}, fora de período de promoção`,
    antes ? `a última foi ${antes.nome} (${dm(antes.inicio)} a ${dm(antes.fim)})` : null,
    depois ? `a próxima é ${depois.nome}, a partir de ${dm(depois.inicio)}` : null,
  ]
    .filter(Boolean)
    .join("; ");
}
