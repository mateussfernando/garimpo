// Estatísticas do histórico de preço de um produto: sem banco e sem rede (testável). Só lê o que o próprio app registrou
// (price_points) e a referência que a página do Promobit já traz. Nunca de site que proíbe leitura por código (JáCotei).
//
// A série vira um ponto por dia (o menor do dia) e perde os valores fora de lugar (IQR): um dia a R$ 1.712 num produto de
// R$ 750 não pode puxar a mediana. O desconto real é contra a mediana; a posição do preço atual (quanto do tempo ele foi
// mais caro) alimenta o D da nota.
//
// Promoções (02/12, src/config/eventos.ts): os dias de 11.11, Black Friday, 12.12... ficam marcados. Com 4 ou mais dias
// fora de promoção, a mediana e a posição saem só deles: a Black Friday não pode baixar o "normal" de janeiro. Sem isso
// (em 02/12, 85% dos preços guardados eram de promoção), vale tudo, e fora de promoção o D vale pela metade.
import { diaSP, eventoDoDia } from "@/config/eventos";

export type PontoPreco = { t: number; cents: number };

export type HistoricoDTO = {
  /** Dias com preço registrado e o tempo que a série cobre. */
  dias: number;
  periodoDias: number;
  medianaCents: number;
  minimoCents: number;
  maximoCents: number;
  /** Quanto do tempo o preço foi MAIOR que o de agora (0 a 1). */
  maisBaratoQue: number;
  /** (mediana − preço) ÷ mediana, em %; negativo = está acima do normal. */
  descontoRealPct: number;
  /** (preço "de" − preço) ÷ preço "de", em %; null = a loja não anunciou "de". */
  anunciadoPct: number | null;
  /** O preço de agora é o menor da série. */
  menorDaSerie: boolean;
  /** Só com 14+ dias e 5+ pontos: "black-fraude" (subiu 15%+ e o desconto só o devolve) ou "referencia-inflada". */
  selo: "black-fraude" | "referencia-inflada" | null;
  /** De que dias saíram a mediana, o desconto real e a posição: só fora de promoção (com 4+ dias assim) ou todos. */
  medianaDe: "fora-de-promocao" | "todos";
  /** Dias da série que caíram num período de promoção (11.11, Black Friday, 12.12...). */
  diasEmPromocao: number;
  /** O menor preço em período de promoção, com o evento e o dia (DD/MM); null = nenhum dia de promoção na série. */
  menorEmPromocao: { cents: number; evento: string; dia: string } | null;
  /** O evento de agora; null = hoje não é período de promoção. */
  promocaoAgora: string | null;
};

const DIA_MS = 86_400_000;
export const MIN_DIAS_D = 4;
export const MIN_DIAS_SELO = 5;
export const MIN_PERIODO_SELO = 14;

/** Mediana em centavos inteiros; null sem valores. A única do app: a nota, o Detalhe, os Alvos e a IA usam esta. */
export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}
const quartil = (s: number[], q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))];

/** O menor preço de cada dia (de São Paulo, como o Detalhe e o calendário de promoções), em ordem de data. */
export function menorPorDia(pontos: PontoPreco[]): PontoPreco[] {
  const por = new Map<string, PontoPreco>();
  for (const p of pontos) {
    if (!(p.cents > 0)) continue;
    // Em UTC, 21h em São Paulo já é amanhã: duas noites com o app aberto contavam 3 dias (auditoria de 15/12).
    const dia = diaSP(p.t);
    const cur = por.get(dia);
    if (!cur || p.cents < cur.cents) por.set(dia, { t: p.t, cents: p.cents });
  }
  return [...por.values()].sort((a, b) => a.t - b.t);
}

/** Tira o que passa de 1,5 intervalos interquartis (precisa de 4+ dias). */
export function semForaDeLugar(serie: PontoPreco[]): PontoPreco[] {
  if (serie.length < 4) return serie;
  const s = serie.map((p) => p.cents).sort((a, b) => a - b);
  const q1 = quartil(s, 0.25);
  const q3 = quartil(s, 0.75);
  const folga = 1.5 * (q3 - q1);
  const ok = serie.filter((p) => p.cents >= q1 - folga && p.cents <= q3 + folga);
  return ok.length >= 3 ? ok : serie;
}

/** null = pouca história para dizer algo (menos de 4 dias com preço). */
export function estatisticas(pontos: PontoPreco[], atualCents: number | null, listaCents: number | null, agora: number): HistoricoDTO | null {
  if (atualCents == null || atualCents <= 0) return null;
  const diaria = menorPorDia(pontos.filter((p) => p.t <= agora));
  if (diaria.length < MIN_DIAS_D) return null;
  const serie = semForaDeLugar(diaria);
  // Dias de promoção marcados; a base (mediana, desconto real, posição) sai dos dias normais quando há 4 ou mais deles.
  const eventos = diaria.map((p) => ({ p, ev: eventoDoDia(p.t) }));
  const normais = eventos.filter((x) => !x.ev).map((x) => x.p);
  const soNormais = normais.length >= MIN_DIAS_D;
  const base = soNormais ? semForaDeLugar(normais).map((p) => p.cents) : serie.map((p) => p.cents);
  const med = median(base)!;
  const valores = serie.map((p) => p.cents);
  const periodo = Math.max(1, Math.round((serie[serie.length - 1].t - serie[0].t) / DIA_MS));
  const acima = base.filter((v) => v > atualCents).length + base.filter((v) => v === atualCents).length / 2;
  const min = Math.min(...valores);
  const max = Math.max(...valores);
  let menorEmPromocao: HistoricoDTO["menorEmPromocao"] = null;
  for (const { p, ev } of eventos) {
    if (ev && (!menorEmPromocao || p.cents < menorEmPromocao.cents)) {
      const d = diaSP(p.t);
      menorEmPromocao = { cents: p.cents, evento: ev.nome, dia: `${d.slice(8, 10)}/${d.slice(5, 7)}` };
    }
  }
  const anunciado = listaCents != null && listaCents > atualCents ? ((listaCents - atualCents) / listaCents) * 100 : null;

  let selo: HistoricoDTO["selo"] = null;
  if (serie.length >= MIN_DIAS_SELO && periodo >= MIN_PERIODO_SELO && anunciado != null) {
    const corte = agora - 7 * DIA_MS;
    const antigos = serie.filter((p) => p.t < corte).map((p) => p.cents);
    const recentes = serie.filter((p) => p.t >= corte).map((p) => p.cents);
    if (antigos.length >= 3 && recentes.length >= 1) {
      const antes = median(antigos)!;
      // O preço subiu 15%+ na semana de antes e o "desconto" só o devolve ao patamar de antes.
      if (anunciado >= 10 && median(recentes)! >= antes * 1.15 && atualCents <= antes * 1.05) selo = "black-fraude";
    }
    // O preço "de" nunca apareceu na série: referência inflada.
    // (Compara com a série inteira, não a filtrada: um "de" que já apareceu num dia isolado não é inventado.)
    const maxBruto = Math.max(...diaria.map((p) => p.cents));
    if (!selo && anunciado >= 15 && listaCents! > maxBruto * 1.05) selo = "referencia-inflada";
  }

  return {
    dias: serie.length,
    periodoDias: periodo,
    medianaCents: Math.round(med),
    minimoCents: min,
    maximoCents: max,
    maisBaratoQue: acima / base.length,
    descontoRealPct: Math.round(((med - atualCents) / med) * 1000) / 10,
    anunciadoPct: anunciado == null ? null : Math.round(anunciado * 10) / 10,
    menorDaSerie: atualCents <= min,
    selo,
    medianaDe: soNormais ? "fora-de-promocao" : "todos",
    diasEmPromocao: eventos.filter((x) => x.ev).length,
    menorEmPromocao,
    promocaoAgora: eventoDoDia(agora)?.nome ?? null,
  };
}

/**
 * D (desconto real) de 0 a 1 para a nota. Com série própria vale a posição do preço nela. Só com o mínimo e o máximo do
 * Promobit (sem série), a posição entre os dois, puxada para o meio: são dois números, não uma série.
 */
export function pontoD(h: HistoricoDTO | null, ref: { minCents: number | null; maxCents: number | null } | null, atualCents: number | null): number | null {
  // Mediana com dias de promoção (ainda sem 4 dias normais) e hoje fora de promoção: o "normal" da série está baixo
  // demais, e um preço normal pareceria caro. A posição vale pela metade, puxada para o meio.
  if (h && h.medianaDe === "todos" && h.diasEmPromocao > 0 && h.promocaoAgora == null) return 0.5 + (h.maisBaratoQue - 0.5) * 0.5;
  if (h) return h.maisBaratoQue;
  if (atualCents == null || !ref || ref.minCents == null || ref.maxCents == null || ref.maxCents <= ref.minCents) return null;
  const cru = Math.max(0, Math.min(1, (ref.maxCents - atualCents) / (ref.maxCents - ref.minCents)));
  return 0.5 + (cru - 0.5) * 0.5;
}
