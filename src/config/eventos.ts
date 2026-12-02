// Calendário de promoções (pedido do usuário, 02/12): os períodos em que os preços caem para o ano inteiro. O histórico
// marca esses dias, o desconto real da nota compara o preço com a mediana FORA deles (a Black Friday não pode baixar o
// "normal" de janeiro) e a IA sabe em que período estamos. Datas no fuso de São Paulo (AAAA-MM-DD), início e fim inclusive.
// Os períodos pegam um dia antes e um depois do dia oficial: as lojas começam e terminam em horas diferentes.
// Para mudar uma data, mexa aqui; o Prime Day só entra depois de a Amazon anunciar.

export type Evento = { slug: string; nome: string; inicio: string; fim: string };

const MS_DIA = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const somaDias = (dia: string, n: number) => iso(new Date(Date.parse(`${dia}T12:00:00Z`) + n * MS_DIA));

/** Black Friday: a sexta-feira depois da quarta quinta-feira de novembro (27/11 em 2026). */
export function blackFriday(ano: number): string {
  const primeiro = new Date(Date.UTC(ano, 10, 1, 12));
  const primeiraQuinta = 1 + ((4 - primeiro.getUTCDay() + 7) % 7);
  return iso(new Date(Date.UTC(ano, 10, primeiraQuinta + 21 + 1, 12)));
}

function doAno(ano: number): Evento[] {
  const bf = blackFriday(ano);
  return [
    { slug: "consumidor", nome: "Semana do Consumidor", inicio: `${ano}-03-10`, fim: `${ano}-03-16` },
    { slug: "11-11", nome: "11.11", inicio: `${ano}-11-10`, fim: `${ano}-11-12` },
    // A semana da Black Friday até a Cyber Monday (3 dias depois), mais um dia: em 2026, de 20/11 a 01/12.
    { slug: "black-friday", nome: "Black Friday", inicio: somaDias(bf, -7), fim: somaDias(bf, 4) },
    { slug: "12-12", nome: "12.12", inicio: `${ano}-12-11`, fim: `${ano}-12-13` },
  ];
}

/** Prime Day da Amazon: muda todo ano. 2026: 1 a 7/07, com esquenta desde 29/06 (anúncio da Amazon, junho de 2026). */
const PRIME_DAY: Evento[] = [{ slug: "prime-day", nome: "Prime Day", inicio: "2026-06-29", fim: "2026-07-07" }];

export const EVENTOS: Evento[] = [...[2025, 2026, 2027, 2028].flatMap(doAno), ...PRIME_DAY].sort((a, b) => a.inicio.localeCompare(b.inicio));

/** O dia (AAAA-MM-DD) em São Paulo de um instante; um texto AAAA-MM-DD passa como está. */
export function diaSP(t: number | Date | string): string {
  if (typeof t === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  return new Date(t).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
}

/** O evento de promoção daquele dia, ou null. */
export function eventoDoDia(t: number | Date | string): Evento | null {
  const d = diaSP(t);
  return EVENTOS.find((e) => e.inicio <= d && d <= e.fim) ?? null;
}

const dm = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

/** Para a IA: o dia de hoje e o período ("na Black Friday", ou fora de promoção com a última e a próxima). */
export function descreverPeriodo(t: number | Date): string {
  const d = diaSP(t);
  const hoje = `${dm(d)}/${d.slice(0, 4)}`;
  const agora = eventoDoDia(d);
  if (agora) return `${hoje}, durante ${agora.nome} (${dm(agora.inicio)} a ${dm(agora.fim)})`;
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
