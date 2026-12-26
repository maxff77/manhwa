import { createHash } from "node:crypto";

import { prisma } from "@/lib/db";
import { ownCovers } from "@/lib/image-url";
import { KNOWN_SERIES } from "@/lib/known-series";
import type { SeriesRow } from "@/lib/series-list";
import { syncSeries } from "@/ingest/catalog";
import { getSourceAdapter } from "@/sources/registry";
import { SourceError } from "@/sources/types";

const RECOMMENDED_SIZE = 12;

type Candidate = SeriesRow & {
  id: string;
  synopsis: string | null;
  genres: string[];
  /** Usuarios distintos que la siguen o la leen. */
  popularity: number;
};

/**
 * Series conocidas más las seguidas o leídas, mejores primero. Los empates van
 * por actualización reciente y número del Capítulo más alto; nunca por cuántos
 * Capítulos hay guardados, que en las no sincronizadas sale incompleto.
 */
function loadCandidates(): Promise<Candidate[]> {
  return prisma.$queryRaw<Candidate[]>`
    SELECT s."id", s."slug", s."title", s."synopsis", s."genres", s."coverSourceUrl" AS "coverUrl",
           s."status"::text AS "status", c."latestNumber", c."latestAt",
           COALESCE(pop."total", 0) AS "popularity"
    FROM "series" s
    LEFT JOIN LATERAL (
      SELECT max(ch."number") AS "latestNumber", max(ch."publishedAt") AS "latestAt"
      FROM "chapters" ch WHERE ch."seriesId" = s."id"
    ) c ON true
    LEFT JOIN (
      SELECT x."seriesId", count(DISTINCT x."userId")::int AS "total"
      FROM (
        SELECT "seriesId", "userId" FROM "follows"
        UNION ALL SELECT "seriesId", "userId" FROM "progress"
        UNION ALL SELECT ch."seriesId", r."userId" FROM "chapter_reads" r
          JOIN "chapters" ch ON ch."id" = r."chapterId"
      ) x
      GROUP BY x."seriesId"
    ) pop ON pop."seriesId" = s."id"
    WHERE s."deletedAt" IS NULL AND NOT s."erotic"
      AND (s."slug" = ANY(${KNOWN_SERIES}) OR pop."total" > 0)
    ORDER BY "popularity" DESC, c."latestAt" DESC NULLS LAST, c."latestNumber" DESC NULLS LAST, s."slug"
  `;
}

// Gana el menor hash de (día, slug): no depende del orden, así que un Capítulo
// nuevo a media tarde no cambia la destacada. El día es el UTC.
const dailyRank = (day: string, slug: string) => createHash("sha1").update(`${day}:${slug}`).digest("hex");

/**
 * El primer Capítulo de la Serie. Una Serie nunca visitada solo tiene la última
 * tanda: se sincroniza antes, una vez, o «Empezar a leer» abriría uno
 * intermedio. Si la Fuente falla no se ofrece el botón.
 */
async function firstChapter({ id, slug }: Candidate) {
  const unsynced = () => prisma.seriesSource.count({ where: { seriesId: id, chaptersSyncedAt: null } });
  if (await unsynced()) {
    try {
      await syncSeries(
        { db: prisma, source: getSourceAdapter(), log: (event) => console.log(JSON.stringify(event)) },
        slug,
      );
    } catch (error) {
      if (!(error instanceof SourceError)) throw error;
    }
    if (await unsynced()) return null;
  }
  return prisma.chapter.findFirst({
    where: { seriesId: id },
    orderBy: { number: "asc" },
    select: { externalId: true },
  });
}

/** Destacada del día y recomendadas (#89), iguales para todos. */
export async function loadFeatured(now: number) {
  const candidates = ownCovers(await loadCandidates());
  const day = new Date(now).toISOString().slice(0, 10);
  // Se elige entre las conocidas: ese conjunto no cambia cuando alguien sigue
  // otra Serie a media tarde. Sin ninguna, entre las seguidas o leídas.
  const known = candidates.filter((serie) => KNOWN_SERIES.includes(serie.slug));
  const [featured] = [...(known.length > 0 ? known : candidates)].sort((a, b) =>
    dailyRank(day, a.slug).localeCompare(dailyRank(day, b.slug)),
  );
  if (!featured) return null;
  return {
    featured,
    reason: featured.popularity > 0 ? "Otros Usuarios de Suki la siguen o la leen" : "Una Serie muy conocida",
    first: await firstChapter(featured),
    recommended: candidates.filter((serie) => serie !== featured).slice(0, RECOMMENDED_SIZE),
  };
}
