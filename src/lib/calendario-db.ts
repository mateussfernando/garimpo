// Os números da página Calendário: quantas ofertas de produto e quantos preços conferidos o Garimpo guardou em cada período
// de promoção que já começou (dias no fuso de São Paulo). Uma consulta só para todos os períodos.
import { EVENTOS, diaSP } from "@/config/eventos";
import { chaveDoEvento, montarCalendario, type CalendarioDTO } from "@/lib/calendario";
import { prisma } from "@/lib/db/prisma";

export async function getCalendario(agora: number = Date.now()): Promise<CalendarioDTO> {
  const primeira = await prisma.offer.findFirst({ orderBy: { createdAt: "asc" }, select: { createdAt: true } });
  const primeiroDia = primeira ? diaSP(primeira.createdAt) : null;
  const hoje = diaSP(agora);
  const janelas = primeiroDia ? EVENTOS.filter((e) => e.inicio <= hoje && e.fim >= primeiroDia) : [];
  const vistos = new Map<string, { ofertas: number; precos: number }>();
  if (janelas.length) {
    const linhas = await prisma.$queryRaw<{ slug: string; inicio: string; ofertas: number; precos: number }[]>`
      select v.slug, v.inicio,
        (select count(*)::int from offers o
          where o.kind = 'produto' and (o.created_at at time zone 'America/Sao_Paulo')::date between v.inicio::date and v.fim::date) as ofertas,
        (select count(*)::int from price_points p
          where (p.observed_at at time zone 'America/Sao_Paulo')::date between v.inicio::date and v.fim::date) as precos
      from jsonb_to_recordset(${JSON.stringify(janelas.map((e) => ({ slug: e.slug, inicio: e.inicio, fim: e.fim })))}::jsonb)
        as v(slug text, inicio text, fim text)`;
    for (const l of linhas) vistos.set(chaveDoEvento(l), { ofertas: l.ofertas, precos: l.precos });
  }
  return montarCalendario(agora, vistos, primeiroDia);
}
