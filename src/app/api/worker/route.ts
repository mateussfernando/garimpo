import { connection } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { exigirOuVisitante } from "@/lib/sessao";
import { workerVivo } from "@/lib/worker-beat";

// O worker (neste PC) está de pé? Uma consulta só, aberta ao visitante: o selo "Ao vivo" do topo depende disso.
// Devolve só se está ligado e a hora do último sinal: nada de nome de máquina nem de papéis (isso é do Painel).
export async function GET() {
  await connection();
  const eu = await exigirOuVisitante("ofertas.ver");
  if (eu instanceof Response) return eu;
  const ultimo = await prisma.workerState.aggregate({ _max: { beatAt: true } });
  const beatAt = ultimo._max.beatAt;
  return Response.json({ on: workerVivo(beatAt), beatAt: beatAt?.toISOString() ?? null }, { headers: { "Cache-Control": "no-store" } });
}
