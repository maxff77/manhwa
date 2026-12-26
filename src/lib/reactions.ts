/** Set fijo de Reacciones (docs/specs/comments.md); lo comparten API y cliente. */
export const REACTIONS = { LIKE: "👍", LOVE: "❤️", LAUGH: "😂", WOW: "😮", SAD: "😢" } as const;

export type ReactionType = keyof typeof REACTIONS;

/** Cómo se llama cada una: se lee en la barra de Hilo y lo dice el lector de pantalla. */
export const REACTION_NAMES: Record<ReactionType, string> = {
  LIKE: "Bueno",
  LOVE: "Me encanta",
  LAUGH: "Divertido",
  WOW: "Sorpresa",
  SAD: "Triste",
};

/** Conteo por emoji y la Reacción de quien consulta. */
export type ReactionSummary = {
  reactions: Partial<Record<ReactionType, number>>;
  myReaction: ReactionType | null;
};

/** Cómo queda el conteo al poner, cambiar o quitar (`null`) la propia, sin esperar al servidor. */
export function withMine({ reactions, myReaction }: ReactionSummary, next: ReactionType | null): ReactionSummary {
  const counts = { ...reactions };
  if (myReaction) counts[myReaction] = Math.max(0, (counts[myReaction] ?? 0) - 1);
  if (next) counts[next] = (counts[next] ?? 0) + 1;
  return { reactions: counts, myReaction: next };
}
