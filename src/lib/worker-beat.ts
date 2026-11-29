// "Ao vivo" de verdade (27/11): o selo do topo não pode dizer "Ao vivo" só porque o navegador está conectado ao site.
// O worker (neste PC) grava um sinal de vida em worker_state a cada 20 s; passou de 90 s sem sinal, a coleta está parada.

/** De quanto em quanto tempo o worker grava o sinal de vida. */
export const BATIMENTO_MS = 20_000;
/** Sem sinal por mais que isso = worker parado (4 batimentos perdidos). */
export const LIMITE_SEM_SINAL_MS = 90_000;

/** O último sinal de vida é recente o bastante? */
export function workerVivo(beatAt: Date | string | null | undefined, agora = Date.now(), limiteMs = LIMITE_SEM_SINAL_MS): boolean {
  if (!beatAt) return false;
  const t = typeof beatAt === "string" ? Date.parse(beatAt) : beatAt.getTime();
  return Number.isFinite(t) && agora - t < limiteMs;
}

export type EstadoSelo = "vivo" | "sem-coleta" | "reconectando";

/**
 * Estado do selo: sem conexão com o site = reconectando; conectado mas o worker parado = sem coleta; o resto = ao vivo.
 * workerOn null = ainda não se sabe (primeira busca): vale só a conexão, para o selo não piscar âmbar ao abrir a página.
 */
export function estadoDoSelo(live: boolean, workerOn: boolean | null): EstadoSelo {
  if (!live) return "reconectando";
  return workerOn === false ? "sem-coleta" : "vivo";
}
