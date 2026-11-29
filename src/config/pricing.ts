// Preços por milhão de tokens (US$). Fonte: tabela de modelos da Anthropic, conferida em 10/11/2026.
// Haiku 5.5: US$ 0,10 de entrada e US$ 0,50 de saída até 100 mil tokens por prompt;
// acima disso, US$ 0,50 e US$ 2,50. O app só usa este modelo, em qualquer provedor.

/** AI_MODEL no ambiente troca o modelo do claude -p (usado para comparar modelos, 29/11); o padrão é o Haiku 5.5. */
export const AI_MODEL = process.env.AI_MODEL || "claude-haiku-5-5";

/** Acima disto (% da janela de 5 h da assinatura), as análises automáticas da IA esperam; o botão "Chamar IA agora" não. */
export const AI_AUTO_STOP_PCT = 85;

/** Quantos lotes de análise vão à IA ao mesmo tempo (cada um é um `claude -p` separado). Máximo 3, pedido do usuário em 11/11. */
export const AI_PARALLEL = 3;

/**
 * Antigravity CLI (`agy -p`), escolhido na tela pelo usuário em 18/11. Não tem Haiku: o mais simples dele é o
 * Gemini 3.8 Flash Low (AGY_MODEL no .env troca). Pela conta do Antigravity, sem custo informado na resposta.
 */
export const AGY_MODEL = process.env.AGY_MODEL ?? "gemini-3.8-flash-low";
/** Lotes de análise pelo agy ao mesmo tempo, além dos do Claude quando os dois rodam juntos. */
export const AGY_PARALLEL = 3;

const HAIKU = { inPerM: 0.1, outPerM: 0.5, inPerMLong: 0.5, outPerMLong: 2.5, longAbove: 100_000 };

export function costUsd(inputTokens: number, outputTokens: number): number {
  const long = inputTokens > HAIKU.longAbove;
  const inRate = long ? HAIKU.inPerMLong : HAIKU.inPerM;
  const outRate = long ? HAIKU.outPerMLong : HAIKU.outPerM;
  return (inputTokens * inRate + outputTokens * outRate) / 1_000_000;
}
