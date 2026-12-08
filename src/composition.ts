import { prisma } from "./lib/db";
import { createPushSender } from "./lib/push";
import { getSourceAdapter } from "./sources/registry";
import type { PushSender } from "./ingest/alerts";
import type { SourceAdapter } from "./sources/types";

export interface Composition {
  db: typeof prisma;
  source: SourceAdapter;
  push: PushSender;
}

/**
 * Composition root (v1.md): Prisma + el registry de Fuentes + el emisor de
 * push. Falla si `SOURCE_ADAPTER` no existe o no tiene adaptador; nunca cae en
 * `fake`.
 *
 * El emisor se construye AQUÍ pero con evaluación perezosa: `instrumentation.ts`
 * llama a esta función al arrancar la app, y la app no envía Alertas (eso es del
 * job). Exigir VAPID en el arranque tumbaría la app entera —y el arnés de tests,
 * que no las configura— por unas claves que solo usa `npm run alerts:poll`.
 * La primera llamada real sí lanza si faltan (ver `createPushSender`).
 *
 * El job usa su propio cliente (`createJobClient`, una conexión sin eviction
 * para el advisory lock), así que toma solo `source` y `push` de aquí.
 */
export function createComposition(): Composition {
  let sender: PushSender | undefined;
  return {
    db: prisma,
    source: getSourceAdapter(),
    push: (subscription, payload) =>
      (sender ??= createPushSender())(subscription, payload),
  };
}
