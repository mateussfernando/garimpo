import { connection } from "next/server";
import { getCalendario } from "@/lib/calendario-db";
import { exigirOuVisitante } from "@/lib/sessao";

// A página Calendário (02/12): os períodos de promoção e o que o Garimpo viu em cada um. Só leitura, aberta como a Vitrine.
export async function GET() {
  await connection();
  const eu = await exigirOuVisitante("ofertas.ver");
  if (eu instanceof Response) return eu;
  return Response.json(await getCalendario(), { headers: { "Cache-Control": "no-store" } });
}
