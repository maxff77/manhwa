import sharp from "sharp";

import type { PrismaClient } from "../generated/prisma/client";
import { SourceError, type SourceAdapter } from "../sources/types";

export interface PageSyncDeps {
  db: PrismaClient;
  source: SourceAdapter;
  log: (event: Record<string, unknown>) => void;
}

/**
 * Sincronización al abrir un Capítulo (#24): cada apertura pide
 * `getChapterPages` y reemplaza el conjunto por posición (upsert + borrado de
 * las posiciones sobrantes). Un fallo del adapter no toca la DB: si ya hay
 * Páginas persistidas se sirven las existentes y se registra el error; si no
 * hay ninguna, se propaga para que la API responda 502 (v1.md).
 */
export async function syncChapterPages(
  deps: PageSyncDeps,
  seriesExternalId: string,
  chapterId: string,
  chapterExternalId: string,
): Promise<void> {
  const { db, source, log } = deps;
  let pages;
  try {
    pages = await source.getChapterPages(seriesExternalId, chapterExternalId);
  } catch (error) {
    if (!(error instanceof SourceError)) throw error;
    const persisted = await db.page.count({ where: { chapterId } });
    log({
      event: "pages-sync-failed",
      chapterId,
      externalId: chapterExternalId,
      kind: error.kind,
      message: error.message,
      persisted,
    });
    if (persisted > 0) return;
    throw error;
  }
  // Solo las dos primeras posiciones se miden, y solo si cambió su dirección.
  const known = new Map(
    (await db.page.findMany({ where: { chapterId } })).map((row) => [row.position, row]),
  );
  const measured = await Promise.all(
    pages.map(async (page) => {
      const old = known.get(page.position);
      const alreadyMeasured = old?.sourceUrl === page.url && old.width !== null;
      // 0×0 = se intentó y no se pudo: se muestra y no se vuelve a descargar.
      const size = alreadyMeasured
        ? old
        : page.position < AD_POSITIONS
          ? ((await imageSize(page.url)) ?? { width: 0, height: 0 })
          : null;
      return { ...page, width: size?.width ?? null, height: size?.height ?? null };
    }),
  );
  const isAd = (page: (typeof measured)[number]) =>
    page.position < AD_POSITIONS && (page.width ?? 0) > (page.height ?? Infinity);
  // Ante la duda se muestra: nunca se oculta el Capítulo entero.
  const hideNone = measured.every(isAd);
  // Reemplazo por posición en una transacción: un corte no deja el conjunto a
  // medias. La identidad es `(chapterId, position)` (image-pipeline.md).
  await db.$transaction(async (tx) => {
    for (const page of measured) {
      const data = {
        sourceUrl: page.url,
        width: page.width,
        height: page.height,
        hidden: !hideNone && isAd(page),
      };
      await tx.page.upsert({
        where: { chapterId_position: { chapterId, position: page.position } },
        create: { chapterId, position: page.position, ...data },
        update: data,
      });
      if (data.hidden) {
        log({ event: "page-hidden", chapterId, position: page.position, reason: "horizontal", sourceUrl: page.url });
      }
    }
    await tx.page.deleteMany({
      where: { chapterId, position: { gte: pages.length } },
    });
  });
  log({ event: "pages-synced", chapterId, externalId: chapterExternalId, pages: pages.length });
}

/** Páginas que se entregan al Usuario, en orden de lectura. */
export function visiblePages(db: PrismaClient, chapterId: string) {
  return db.page.findMany({
    where: { chapterId, hidden: false },
    orderBy: { position: "asc" },
    select: { id: true, position: true },
  });
}

const AD_POSITIONS = 2;

/** Medidas de la imagen, o null si no se pudo descargar o leer a tiempo. */
async function imageSize(url: string) {
  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5_000) });
    if (!res.ok) return null;
    const { width, height } = await sharp(await res.arrayBuffer()).metadata();
    return width && height ? { width, height } : null;
  } catch {
    return null;
  }
}
