import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { ownCovers } from "@/lib/image-url";

/** Lecturas de Series que comparten el inicio y el Catálogo. */
export type SeriesRow = {
  slug: string;
  title: string;
  coverUrl: string | null;
  status: string;
  latestNumber: number | null;
  latestAt: Date | null;
};

/** Series ordenadas por su último Capítulo; `where` filtra sobre `s`. */
export function loadSeries(
  where: Prisma.Sql,
  limit: number,
  orderBy: Prisma.Sql = Prisma.sql`c."publishedAt" DESC NULLS LAST, s."titleNormalized" ASC, s."id" ASC`,
  offset = 0,
): Promise<SeriesRow[]> {
  // ponytail: el Capítulo más reciente por Serie vía LATERAL; Prisma no ordena por agregado.
  return prisma.$queryRaw<SeriesRow[]>`
    SELECT s."slug", s."title", s."coverSourceUrl" AS "coverUrl", s."status"::text AS "status",
           c."number" AS "latestNumber", c."publishedAt" AS "latestAt"
    FROM "series" s
    LEFT JOIN LATERAL (
      SELECT ch."number", ch."publishedAt" FROM "chapters" ch
      WHERE ch."seriesId" = s."id"
      ORDER BY ch."publishedAt" DESC NULLS LAST, ch."number" DESC
      LIMIT 1
    ) c ON true
    ${where}
    ORDER BY ${orderBy}
    LIMIT ${limit} OFFSET ${offset}
  `.then(ownCovers);
}

/** Huella barata del estado del Catálogo; también da el total de Series. */
export async function catalogStats() {
  const [row] = await prisma.$queryRaw<Array<{ series: bigint; chapters: bigint; newest: Date | null }>>`
    SELECT (SELECT count(*) FROM "series" WHERE "deletedAt" IS NULL) AS series,
           (SELECT count(*) FROM "chapters" ch JOIN "series" s ON s."id" = ch."seriesId"
             WHERE s."deletedAt" IS NULL) AS chapters,
           (SELECT MAX(ch."publishedAt") FROM "chapters" ch JOIN "series" s ON s."id" = ch."seriesId"
             WHERE s."deletedAt" IS NULL) AS newest
  `;
  return {
    total: Number(row.series),
    fingerprint: `${row.series}:${row.chapters}:${row.newest?.getTime() ?? 0}`,
  };
}
