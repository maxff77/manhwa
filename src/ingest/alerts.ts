import type { PrismaClient } from "../generated/prisma/client";
import { SourceError, type SourceAdapter } from "../sources/types";

/** Payload de la Alerta (alerts.md §Envío del aviso). */
export interface AlertPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Emisor inyectable: los tests afirman payloads sin llamar a un servicio real. */
export type PushSender = (subscription: PushTarget, payload: AlertPayload) => Promise<void>;

export interface AlertDeps {
  db: PrismaClient;
  source: SourceAdapter;
  push: PushSender;
  log: (event: Record<string, unknown>) => void;
}

/**
 * Una pasada del poller (#33): Series vencidas con Seguimientos con alertas,
 * detección por `listRecentChapters` y un push agrupado por Serie.
 */
export async function pollAlerts(
  deps: AlertDeps,
): Promise<{ checked: number; failed: number }> {
  const { db, source, push, log } = deps;
  const due = await db.seriesSource.findMany({
    where: {
      OR: [{ nextCheckAt: null }, { nextCheckAt: { lte: new Date() } }],
      series: { deletedAt: null, follows: { some: { alerts: true } } },
    },
    take: 100,
    orderBy: { nextCheckAt: "asc" },
    include: {
      series: {
        select: {
          id: true,
          slug: true,
          title: true,
          status: true,
          // Solo los Seguimientos con alertas activas reciben el aviso: la
          // query exterior decide si se sondea, esta decide a quién.
          follows: {
            where: { alerts: true },
            select: { userId: true, createdAt: true },
          },
        },
      },
    },
  });

  let checked = 0;
  let failed = 0;
  for (const link of due) {
    const serie = link.series;
    const startedAt = new Date();
    const known = await db.chapter.findMany({
      where: { seriesId: serie.id, sourceId: link.sourceId },
      select: { externalId: true, number: true, publishedAt: true, createdAt: true },
    });
    const knownIds = new Set(known.map((c) => c.externalId));

    const fresh: Array<{ externalId: string; number: number; title: string | null; publishedAt: Date | null }> = [];
    try {
      let cursor: string | undefined;
      let pages = 0;
      let hitKnown = false;
      do {
        const page = await source.listRecentChapters(link.externalId, cursor);
        pages++;
        for (const chapter of page.items) {
          if (knownIds.has(chapter.externalId)) {
            // El conocido corta el recorrido: lo que venga detrás es más
            // antiguo y ya está en la DB (alerts.md §Detección).
            hitKnown = true;
            break;
          }
          if (chapter.number === null) {
            log({
              event: "chapter-skipped",
              reason: "number-null",
              seriesExternalId: link.externalId,
              externalId: chapter.externalId,
            });
            continue;
          }
          fresh.push({
            externalId: chapter.externalId,
            number: chapter.number,
            title: chapter.title ?? null,
            publishedAt: chapter.publishedAt ?? null,
          });
        }
        if (hitKnown) break;
        cursor = page.nextCursor;
      } while (cursor !== undefined && pages < 3);

      if (!hitKnown && pages === 3 && cursor !== undefined) {
        log({ event: "alerts-anomaly", reason: "three-pages-all-new", seriesExternalId: link.externalId });
      }
    } catch (error) {
      // Solo fallos de la Fuente: cualquier otro error es un bug y se propaga.
      if (!(error instanceof SourceError)) throw error;
      failed++;
      const failures = link.consecutiveFailures + 1;
      log({
        event: "alerts-failed",
        seriesExternalId: link.externalId,
        kind: error.kind,
        message: error.message,
        consecutiveFailures: failures,
      });
      if (failures >= 10) {
        log({ event: "alerts-source-degraded", seriesExternalId: link.externalId, consecutiveFailures: failures });
      }
      // Backoff: 1 h × 2^(fallos−1), tope 24 h. Nunca se desactiva la Serie.
      const backoff = Math.min(HOUR * 2 ** (failures - 1), DAY);
      await db.seriesSource.update({
        where: { id: link.id },
        data: {
          lastCheckedAt: new Date(),
          consecutiveFailures: failures,
          nextCheckAt: new Date(Date.now() + backoff),
        },
      });
      continue;
    }

    let inserted: Array<{
      externalId: string;
      number: number;
      publishedAt: Date | null;
      createdAt: Date;
    }> = [];
    if (fresh.length > 0) {
      // `fresh` llega del más reciente al más viejo. Se recorta ANTES de
      // invertir: si la Fuente entrega páginas más largas que las 40 de
      // Olympus, lo que sobra son los más viejos, no los más recientes
      // (alerts.md §Detección: «se insertan los 120 más recientes»).
      const recientes = fresh.slice(0, MAX_NEW_CHAPTERS);
      // Ascendente: el más antiguo primero.
      recientes.reverse();
      await db.chapter.createMany({
        data: recientes.map((c) => ({ ...c, seriesId: serie.id, sourceId: link.sourceId })),
        skipDuplicates: true,
      });
      // Solo lo que esta pasada insertó de verdad: `skipDuplicates` descarta
      // en silencio un número ya ocupado por otro segmento de URL, y ese
      // Capítulo no es novedad. Se releen las filas creadas ahora.
      inserted = await db.chapter.findMany({
        where: {
          seriesId: serie.id,
          sourceId: link.sourceId,
          externalId: { in: fresh.map((c) => c.externalId) },
          createdAt: { gte: startedAt },
        },
        select: { externalId: true, number: true, publishedAt: true, createdAt: true },
      });
    }

    // El conjunto de Capítulos es POR Seguimiento: quien empezó a seguir
    // después del primero no recibe un cuerpo que nombre Capítulos que ya
    // conocía (alerts.md §Línea base). Los Seguimientos con el mismo conjunto
    // comparten payload y envío, así que una pasada puede emitir dos payloads
    // distintos de la misma Serie (alerts.md §Envío del aviso).
    // La lista de Seguimientos es la foto que trajo la selección de vencidos:
    // quien empiece a seguir a mitad de pasada lo ve la siguiente.
    const grupos = new Map<string, { chapters: typeof inserted; userIds: string[] }>();
    for (const follow of serie.follows) {
      const mine = inserted.filter((c) => follow.createdAt < c.createdAt);
      if (mine.length === 0) continue;
      const key = mine.map((c) => c.externalId).sort().join(",");
      const grupo = grupos.get(key);
      if (grupo) grupo.userIds.push(follow.userId);
      else grupos.set(key, { chapters: mine, userIds: [follow.userId] });
    }

    for (const { chapters, userIds } of grupos.values()) {
      const payload = buildPayload(serie, chapters);
      const subscriptions = await db.pushSubscription.findMany({
        where: { userId: { in: userIds } },
        select: { endpoint: true, p256dh: true, auth: true },
      });
      for (const subscription of subscriptions) {
        await sendPush(db, push, subscription, payload, log);
      }
    }

    // La frescura sale del MAX(publishedAt) con respaldo MAX(createdAt) sobre
    // TODOS los Capítulos de la Serie, no solo los insertados ahora (alerts.md).
    const latest = [...known, ...inserted].reduce<Date | null>((max, c) => {
      const at = c.publishedAt ?? c.createdAt;
      return !max || at > max ? at : max;
    }, null);

    // Jitter de ±20 % por Serie (alerts.md): sin él, todas las Series con la
    // misma cadencia vencen en el mismo tick y concentran las peticiones.
    const cadence = cadenceMs(serie.status, latest);
    const jittered = Math.round(cadence * (0.8 + Math.random() * 0.4));
    await db.seriesSource.update({
      where: { id: link.id },
      data: {
        lastCheckedAt: new Date(),
        consecutiveFailures: 0,
        nextCheckAt: new Date(Date.now() + jittered),
      },
    });
    checked++;
  }
  return { checked, failed };
}

/**
 * Un envío a un dispositivo, para Alertas y Notificaciones. 404/410 =
 * suscripción muerta, se borra; otro error se registra y se conserva.
 */
export async function sendPush(
  db: AlertDeps["db"],
  push: PushSender,
  subscription: PushTarget,
  payload: AlertPayload,
  log: AlertDeps["log"],
) {
  try {
    await push(subscription, payload);
    await db.pushSubscription.update({
      where: { endpoint: subscription.endpoint },
      data: { lastSuccessAt: new Date(), failures: 0 },
    });
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) {
      await db.pushSubscription.deleteMany({ where: { endpoint: subscription.endpoint } });
      log({ event: "push-subscription-removed", endpoint: subscription.endpoint, status });
      return;
    }
    await db.pushSubscription.update({
      where: { endpoint: subscription.endpoint },
      data: { failures: { increment: 1 } },
    });
    log({
      event: "push-failed",
      endpoint: subscription.endpoint,
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

function buildPayload(
  serie: { id: string; slug: string; title: string },
  chapters: Array<{ externalId: string; number: number }>,
): AlertPayload {
  const ordered = [...chapters].sort((a, b) => a.number - b.number);
  const one = ordered.length === 1;
  const numbers = ordered.map((c) => c.number);
  const consecutive = numbers.every((n, i) => i === 0 || n === numbers[i - 1] + 1);
  const fmt = new Intl.NumberFormat("es");
  const body = one
    ? `Capítulo ${fmt.format(numbers[0])}`
    : consecutive
      ? `${ordered.length} capítulos nuevos (${fmt.format(numbers[0])}–${fmt.format(numbers.at(-1)!)})`
      : `${ordered.length} capítulos nuevos`;
  return {
    title: serie.title,
    body,
    url: one
      ? `/series/${serie.slug}/capitulo/${ordered[0].externalId}`
      : `/series/${serie.slug}`,
    tag: `series-${serie.id}`,
  };
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Techo de Capítulos insertados por pasada: 3 páginas de 40 (alerts.md). */
const MAX_NEW_CHAPTERS = 120;

/** Cadencia por estado y frescura del último Capítulo (alerts.md). */
function cadenceMs(status: string, latest: Date | null): number {
  if (status === "COMPLETED" || status === "CANCELLED") return 7 * DAY;
  if (status === "HIATUS") return DAY;
  if (!latest) return DAY;
  const age = Date.now() - latest.getTime();
  if (age <= 7 * DAY) return 15 * MIN;
  if (age <= 30 * DAY) return 6 * HOUR;
  return DAY;
}
