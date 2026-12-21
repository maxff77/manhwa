/** Set fijo de Reacciones (docs/specs/comments.md); lo comparten API y cliente. */
export const REACTIONS = { LIKE: "👍", LOVE: "❤️", LAUGH: "😂", WOW: "😮", SAD: "😢" } as const;

export type ReactionType = keyof typeof REACTIONS;

/** Conteo por emoji y la Reacción de quien consulta. */
export type ReactionSummary = {
  reactions: Partial<Record<ReactionType, number>>;
  myReaction: ReactionType | null;
};
