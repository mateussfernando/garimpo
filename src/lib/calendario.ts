// A página Calendário (02/12): os períodos de promoção (src/config/eventos.ts) deste ano e do próximo, quanto falta para
// o próximo e o que o Garimpo viu em cada um. Puro, sem banco (testável); os números vêm de src/lib/calendario-db.ts.
import { EVENTOS, diaSP, type Evento } from "@/config/eventos";

export type EventoDTO = Evento & {
  ano: number;
  estado: "passou" | "agora" | "vem";
  /** Dias até começar ("vem") ou até acabar ("agora", 0 = acaba hoje); null quando já passou. */
  dias: number | null;
  /** Ofertas de produto e preços conferidos nas lojas durante o período; null = futuro ou antes de o Garimpo existir. */
  visto: { ofertas: number; precos: number } | null;
};

export type CalendarioDTO = {
  /** Hoje em São Paulo (AAAA-MM-DD). */
  hoje: string;
  agora: EventoDTO | null;
  proximo: EventoDTO | null;
  anos: { ano: number; eventos: EventoDTO[] }[];
};

const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000);

/** A chave de um evento num ano, para ligar os números do banco: "black-friday:2026-11-20". */
export const chaveDoEvento = (e: Pick<Evento, "slug" | "inicio">) => `${e.slug}:${e.inicio}`;

/**
 * O calendário de hoje: os eventos deste ano e do próximo, com o estado e os dias de cada um. `vistos` traz os números
 * do banco por chaveDoEvento; `primeiroDia` é o dia da primeira oferta guardada (antes dele, o Garimpo não viu nada).
 */
export function montarCalendario(agora: number | Date, vistos: Map<string, { ofertas: number; precos: number }>, primeiroDia: string | null): CalendarioDTO {
  const hoje = diaSP(agora);
  const ano = Number(hoje.slice(0, 4));
  const eventos: EventoDTO[] = EVENTOS.filter((e) => [ano, ano + 1].includes(Number(e.inicio.slice(0, 4)))).map((e) => {
    const estado: EventoDTO["estado"] = e.fim < hoje ? "passou" : e.inicio <= hoje ? "agora" : "vem";
    const dias = estado === "vem" ? diasEntre(hoje, e.inicio) : estado === "agora" ? diasEntre(hoje, e.fim) : null;
    const antesDoApp = primeiroDia == null || e.fim < primeiroDia;
    const visto = estado === "vem" || antesDoApp ? null : (vistos.get(chaveDoEvento(e)) ?? { ofertas: 0, precos: 0 });
    return { ...e, ano: Number(e.inicio.slice(0, 4)), estado, dias, visto };
  });
  return {
    hoje,
    agora: eventos.find((e) => e.estado === "agora") ?? null,
    proximo: eventos.find((e) => e.estado === "vem") ?? null,
    anos: [ano, ano + 1].map((a) => ({ ano: a, eventos: eventos.filter((e) => e.ano === a) })),
  };
}
