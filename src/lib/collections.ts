import { prisma } from "@/lib/db";
import { coverOf, coverUrl } from "@/lib/image-url";

/** Una Serie de una Colección tal como la pintan la vitrina y el modo «Editar»; un hueco llega sin datos. */
export type CollectionSeriesRow = {
  id: string;
  slug: string | null;
  title: string | null;
  coverUrl: string | null;
  number: number | null;
  unavailable: boolean;
};

/**
 * Series de una Colección en el orden curado, con el «Capítulo N» del Progreso
 * de `userId` (el dueño). Una Serie retirada llega como hueco: sin título,
 * portada ni Capítulo (#46). La vista pública filtra los huecos (#48).
 */
export async function loadCollectionRows(collectionId: string, userId: string): Promise<CollectionSeriesRow[]> {
  const rows = await prisma.$queryRaw<
    Array<{
      id: string;
      slug: string;
      title: string;
      coverUrl: string | null;
      number: number | null;
      unavailable: boolean;
    }>
  >`
    SELECT s."id", s."slug", s."title", s."coverSourceUrl" AS "coverUrl",
           ch."number", (s."deletedAt" IS NOT NULL) AS "unavailable"
    FROM "collection_series" cs
    JOIN "series" s ON s."id" = cs."seriesId"
    LEFT JOIN "progress" p ON p."userId" = ${userId} AND p."seriesId" = s."id"
    LEFT JOIN "chapters" ch ON ch."id" = p."chapterId"
    WHERE cs."collectionId" = ${collectionId}
    ORDER BY cs."position" ASC
  `;
  return rows.map((row) => ({
    ...row,
    slug: row.unavailable ? null : row.slug,
    title: row.unavailable ? null : row.title,
    coverUrl: row.unavailable ? null : coverOf(row.slug, row.coverUrl),
    number: row.unavailable ? null : row.number,
  }));
}

export type CollectionCard = {
  id: string;
  name: string;
  /** Solo las Series visibles: los huecos no cuentan (#45). */
  count: number;
  /** Portadas de las primeras tres Series visibles; null = Serie sin portada. */
  covers: (string | null)[];
  /** Si la Colección ya lleva `seriesId` (panel de la página de Serie). */
  has: boolean;
};

/** Colecciones del Usuario como mini-mazo, de la más nueva a la más vieja (#45, #49). */
export async function loadCollectionCards(userId: string, seriesId = ""): Promise<CollectionCard[]> {
  const rows = await prisma.$queryRaw<
    Array<{ id: string; name: string; count: bigint; covers: (string | null)[]; has: boolean }>
  >`
    SELECT c."id", c."name",
           (SELECT count(*) FROM "collection_series" cs
              JOIN "series" s ON s."id" = cs."seriesId"
             WHERE cs."collectionId" = c."id" AND s."deletedAt" IS NULL) AS "count",
           COALESCE((SELECT array_agg(CASE WHEN v."coverSourceUrl" IS NULL THEN NULL ELSE v."slug" END ORDER BY v."position") FROM (
              SELECT s2."slug", s2."coverSourceUrl", cs2."position" FROM "collection_series" cs2
                JOIN "series" s2 ON s2."id" = cs2."seriesId"
               WHERE cs2."collectionId" = c."id" AND s2."deletedAt" IS NULL
               ORDER BY cs2."position" ASC LIMIT 3
           ) v), ARRAY[]::text[]) AS "covers",
           EXISTS (SELECT 1 FROM "collection_series" cs3
                    WHERE cs3."collectionId" = c."id" AND cs3."seriesId" = ${seriesId}) AS "has"
    FROM "collections" c
    WHERE c."userId" = ${userId}
    ORDER BY c."createdAt" DESC
  `;
  // El SQL devuelve el slug de cada Serie con portada; la URL propia se calcula aquí.
  return rows.map((row) => ({
    ...row,
    count: Number(row.count),
    covers: row.covers.map((slug) => (slug ? coverUrl(slug) : null)),
  }));
}
