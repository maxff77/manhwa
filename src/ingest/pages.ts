import sharp from "sharp";

import type { PrismaClient } from "../generated/prisma/client";
import { isWebUrl } from "../lib/image-url";
import { SourceError, type SourceAdapter } from "../sources/types";
import { AD_HASHES } from "./ad-list";

export interface PageSyncDeps {
  db: PrismaClient;
  source: SourceAdapter;
  log: (event: Record<string, unknown>) => void;
  /** Huellas de anuncios; por defecto, la lista del repositorio. */
  ads?: readonly string[];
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
  const { db, source, log, ads = AD_HASHES } = deps;
  let pages;
  try {
    pages = await source.getChapterPages(seriesExternalId, chapterExternalId);
    const bad = pages.find((page) => !isWebUrl(page.url));
    if (bad) throw new SourceError("PARSE", `Página sin dirección web: ${bad.url}`);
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
  // Solo las 2 primeras y las 2 últimas se revisan, y solo si cambió su dirección.
  const known = new Map(
    (await db.page.findMany({ where: { chapterId } })).map((row) => [row.position, row]),
  );
  const measured = await Promise.all(
    pages.map(async (page) => {
      const edge = page.position < AD_POSITIONS || page.position >= pages.length - AD_POSITIONS;
      const old = known.get(page.position);
      const same = old?.sourceUrl === page.url ? old : undefined;
      // 0×0 y huella vacía = se intentó y no se pudo: se muestra y no se vuelve a descargar.
      const seen =
        edge && (same?.hash ?? null) === null
          ? ((await inspect(page.url)) ?? { width: same?.width ?? 0, height: same?.height ?? 0, hash: "" })
          : same;
      return {
        ...page,
        edge,
        width: seen?.width ?? null,
        height: seen?.height ?? null,
        hash: seen?.hash ?? null,
      };
    }),
  );
  const adReason = ({ position, edge, width, height, hash }: (typeof measured)[number]) => {
    if (position < AD_POSITIONS && (width ?? 0) > (height ?? Infinity)) return "horizontal";
    if (edge && hash && ads.some((ad) => distance(ad, hash) <= MAX_DISTANCE)) return "lista";
    return null;
  };
  // Ante la duda se muestra: nunca se oculta el Capítulo entero.
  const hideNone = measured.every(adReason);
  // Reemplazo por posición en una transacción: un corte no deja el conjunto a
  // medias. La identidad es `(chapterId, position)` (image-pipeline.md).
  await db.$transaction(async (tx) => {
    for (const page of measured) {
      const data = {
        sourceUrl: page.url,
        width: page.width,
        height: page.height,
        hash: page.hash,
        hidden: !hideNone && adReason(page) !== null,
      };
      await tx.page.upsert({
        where: { chapterId_position: { chapterId, position: page.position } },
        create: { chapterId, position: page.position, ...data },
        update: data,
      });
      if (data.hidden) {
        log({ event: "page-hidden", chapterId, position: page.position, reason: adReason(page), sourceUrl: page.url });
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

/**
 * Bits distintos (de 256) hasta los que dos imágenes son el mismo anuncio.
 * Medido el 2026-12-24 con imágenes de Olympus: dos casi iguales dieron 1; las
 * no relacionadas, 96 o más. Sin medir con el mismo anuncio y otro número.
 */
const MAX_DISTANCE = 20;

/** Huella visual (dHash de 256 bits, en hex): cada bit compara dos píxeles vecinos. */
export async function imageHash(image: ArrayBuffer | Uint8Array): Promise<string> {
  const pixels = await sharp(image).grayscale().resize(17, 16, { fit: "fill" }).raw().toBuffer();
  let bits = "";
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) bits += pixels[y * 17 + x]! > pixels[y * 17 + x + 1]! ? "1" : "0";
  }
  return BigInt(`0b${bits}`).toString(16).padStart(64, "0");
}

function distance(a: string, b: string) {
  return (BigInt(`0x${a}`) ^ BigInt(`0x${b}`)).toString(2).replaceAll("0", "").length;
}

/** Medidas y huella de la imagen, o null si no se pudo descargar o leer a tiempo. */
async function inspect(url: string) {
  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5_000) });
    if (!res.ok) return null;
    const image = await res.arrayBuffer();
    const { width, height } = await sharp(image).metadata();
    return width && height ? { width, height, hash: await imageHash(image) } : null;
  } catch {
    return null;
  }
}
