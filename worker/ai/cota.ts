// Provedor sem cota (28/11: o agy respondia "Individual quota reached ... Resets in 137h48m31s" desde a véspera, e o
// worker seguia chamando ele a cada rodada, com 180 chamadas perdidas). Quem fica sem cota sai da escolha até ela
// voltar; o outro provedor segue sozinho. Fica só na memória: depois de reiniciar, uma chamada falha e ele sai de novo.

/** Sem o "Resets in", espera 1 h antes de tentar de novo. */
const ESPERA_PADRAO = 60 * 60 * 1000;

/** Quando a cota volta, pela mensagem do provedor ("Resets in 137h48m31s", "Resets in 12m"). */
export function fimDaCota(msg: string, agora: number): number {
  const m = /resets? in\s+(?:(\d+)\s*d)?\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*m(?!s))?\s*(?:(\d+)\s*s)?/i.exec(msg);
  if (!m || !m.slice(1).some(Boolean)) return agora + ESPERA_PADRAO;
  const [d, h, min, s] = m.slice(1).map((x) => Number(x ?? 0));
  return agora + (((d * 24 + h) * 60 + min) * 60 + s) * 1000;
}

/** A mensagem é de cota esgotada (e não de outro erro)? */
export const ehSemCota = (msg: string) => /quota (?:reached|exceeded)|out of quota|upgrade your subscription/i.test(msg);

const semCota = new Map<string, number>();

/** Marca o provedor como sem cota até `ate`. Devolve true na primeira vez (para avisar uma vez só no log). */
export function marcarSemCota(nome: string, ate: number): boolean {
  const antes = semCota.get(nome);
  semCota.set(nome, ate);
  return !antes || antes < Date.now();
}

/** O provedor tem cota agora? */
export function temCota(nome: string, agora = Date.now()): boolean {
  const ate = semCota.get(nome);
  return ate == null || ate <= agora;
}
