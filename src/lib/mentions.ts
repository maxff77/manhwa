import { outsideLinks } from "@/lib/comment-format";

/** Menciones `@username` (#78). Lo usan el servidor y el Hilo, así que aquí no entra la base de datos. */
export const MAX_MENTIONS = 5;

/**
 * Con grupo de captura, para `split`: los trozos impares son los username. La forma es la de
 * `usernameValidator` (auth.ts); lo que va pegado a una palabra (`ana@example.com`) no cuenta.
 */
export const MENTION = /(?<![\p{L}\p{N}_@.])@([a-z][a-z0-9_]{2,19})(?![\p{L}\p{N}_])/giu;

/** Los username mencionados fuera de enlaces, en minúsculas (así se guardan) y sin repetir. */
export const mentionedIn = (body: string) => [...new Set([...outsideLinks(body).matchAll(MENTION)].map((m) => m[1].toLowerCase()))];
