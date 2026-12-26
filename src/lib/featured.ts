import { createHash } from "node:crypto";

import { prisma } from "@/lib/db";
import { genreLabel } from "@/lib/format";
import { ownCovers } from "@/lib/image-url";
import { KNOWN_SERIES } from "@/lib/known-series";
import type { SeriesRow } from "@/lib/series-list";
import { syncSeries } from "@/ingest/catalog";
import { getSourceAdapter } from "@/sources/registry";

const RECOMMENDED_SIZE = 12;
/** La destacada personal sale de las de puntuación igual o mayor que la décima. */
const PERSONAL_POOL = 10;

// ponytail: memoria por proceso; sin ella, con la Fuente caída cada visita al inicio reintenta y espera.
const RETRY_MS = 10 * 60_000;
const failedAt = new Map<string, number>();

type Candidate = SeriesRow & {
  id: string;
  synopsis: string | null;
  genres: string[];
  /** Usuarios distintos que la siguen o la leen. */
  popularity: number;
};

/** Serie que dice algo de los gustos del Usuario: la lee, la sigue, la guardó (#90) o la eligió como Gusto (#91). */
type Signal = { id: string; title: string; genres: string[]; kind: number };

const CAUSE = ["Porque leíste", "Porque sigues", "Porque guardaste", "Porque elegiste"];

/** Primero lo leído, luego lo seguido, lo guardado y lo elegido al registrarse (#91); dentro de cada uno, lo más reciente. */
async function loadSignals(userId: string): Promise<Signal[]> {
  const rows = await prisma.$queryRaw<Signal[]>`
    SELECT s."id", s."title", s."genres", x."kind"
    FROM (
      SELECT "seriesId", 0 AS "kind", "updatedAt" AS "at" FROM "progress" WHERE "userId" = ${userId}
      UNION ALL SELECT ch."seriesId", 0, r."createdAt" FROM "chapter_reads" r
        JOIN "chapters" ch ON ch."id" = r."chapterId" WHERE r."userId" = ${userId}
      UNION ALL SELECT "seriesId", 1, "createdAt" FROM "follows" WHERE "userId" = ${userId}
      UNION ALL SELECT cs."seriesId", 2, cs."addedAt" FROM "collection_series" cs
        JOIN "collections" col ON col."id" = cs."collectionId" WHERE col."userId" = ${userId}
      UNION ALL SELECT "seriesId", 3, NULL FROM "taste_series" WHERE "userId" = ${userId}
    ) x
    JOIN "series" s ON s."id" = x."seriesId"
    WHERE s."deletedAt" IS NULL AND NOT s."erotic"
    ORDER BY x."kind", x."at" DESC
  `;
  const seen = new Set<string>();
  return rows.filter((row) => !seen.has(row.id) && seen.add(row.id));
}

/**
 * Series conocidas, las seguidas o leídas y las de los géneros pedidos, sin las
 * excluidas, mejores primero. Los empates van
 * por actualización reciente y número del Capítulo más alto; nunca por cuántos
 * Capítulos hay guardados, que en las no sincronizadas sale incompleto.
 */
// ponytail: con señales entran casi todas las Series con género y se puntúan en
// memoria en cada visita; guardar el último Capítulo en Series si el inicio va lento.
function loadCandidates(genres: string[], excluded: string[]): Promise<Candidate[]> {
  return prisma.$queryRaw<Candidate[]>`
    SELECT s."id", s."slug", s."title", s."synopsis", s."genres", s."coverSourceUrl" AS "coverUrl",
           s."status"::text AS "status", c."latestNumber", c."latestAt",
           COALESCE(pop."total", 0) AS "popularity"
    FROM "series" s
    LEFT JOIN LATERAL (
      -- El número y la fecha mostrados son del mismo Capítulo; el empate usa el más alto.
      SELECT (array_agg(ch."number" ORDER BY ch."publishedAt" DESC NULLS LAST, ch."number" DESC))[1] AS "latestNumber",
             max(ch."publishedAt") AS "latestAt", max(ch."number") AS "topNumber"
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
      AND s."id" <> ALL(${excluded}::text[])
      AND (s."slug" = ANY(${KNOWN_SERIES}) OR pop."total" > 0 OR s."genres" && ${genres}::text[])
    ORDER BY "popularity" DESC, c."latestAt" DESC NULLS LAST, c."topNumber" DESC NULLS LAST, s."slug"
  `;
}

// Gana el menor hash de (semilla, slug): no depende del orden, así que un Capítulo
// nuevo a media tarde no cambia la destacada. El día es el UTC.
const dailyRank = (seed: string, slug: string) => createHash("sha1").update(`${seed}:${slug}`).digest("hex");

/**
 * El primer Capítulo de la Serie. Una Serie nunca visitada solo tiene la última
 * tanda: se sincroniza antes, una vez, o «Empezar a leer» abriría uno
 * intermedio. Si falla no se ofrece el botón, y el inicio se sirve igual.
 */
async function firstChapter({ id, slug }: Candidate) {
  const unsynced = () => prisma.seriesSource.count({ where: { seriesId: id, chaptersSyncedAt: null } });
  if (await unsynced()) {
    if (Date.now() - (failedAt.get(slug) ?? 0) < RETRY_MS) return null;
    try {
      await syncSeries(
        { db: prisma, source: getSourceAdapter(), log: (event) => console.log(JSON.stringify(event)) },
        slug,
      );
    } catch (error) {
      // Cualquier fallo: el inicio no se cae por una Serie.
      console.log(JSON.stringify({ event: "featured-sync-failed", slug, error: String(error) }));
    }
    if (await unsynced()) {
      failedAt.set(slug, Date.now());
      return null;
    }
  }
  return prisma.chapter.findFirst({
    where: { seriesId: id },
    orderBy: { number: "asc" },
    select: { externalId: true, series: { select: { synopsis: true, genres: true } } },
  });
}

/** En cuántas señales sale cada género; un género elegido cuenta como una más. «Otros» no dice nada de un gusto. */
function genreWeights(signals: Signal[], chosen: string[]) {
  const weights = new Map<string, number>();
  for (const genre of [...signals.flatMap((signal) => signal.genres), ...chosen]) {
    if (genre.toLowerCase() !== "otros") weights.set(genre, (weights.get(genre) ?? 0) + 1);
  }
  return weights;
}

/** La Serie que comparte al menos dos géneros; con menos, el género de más peso. */
function reasonFor(serie: Candidate, signals: Signal[], weights: Map<string, number>) {
  const shared = serie.genres.filter((genre) => weights.has(genre));
  const overlap = (signal: Signal) => shared.filter((genre) => signal.genres.includes(genre)).length;
  const [cause] = [...signals].sort((a, b) => overlap(b) - overlap(a));
  // Sin Series que señalar (solo géneros elegidos) queda el motivo por género.
  if (cause && overlap(cause) >= 2) return `${CAUSE[cause.kind]} ${cause.title}`;
  const [genre] = shared.sort((a, b) => weights.get(b)! - weights.get(a)!);
  // «Popular» solo si es conocida o alguien la sigue o la lee.
  const popular = serie.popularity > 0 || KNOWN_SERIES.includes(serie.slug);
  return `${popular ? "Popular en" : "Más de"} ${genreLabel(genre)}`;
}

type Proposal = Candidate & { reason?: string };

/**
 * Destacada del día y recomendadas. Con señales salen de los géneros del Usuario
 * (#90); sin sesión, sin señales o sin coincidencias, lo general (#89).
 */
export async function loadFeatured(now: number, userId?: string) {
  const signals = userId ? await loadSignals(userId) : [];
  const user = userId
    ? await prisma.user.findUnique({ where: { id: userId }, select: { tasteGenres: true } })
    : null;
  const weights = genreWeights(signals, user?.tasteGenres ?? []);
  const candidates = ownCovers(
    await loadCandidates(
      [...weights.keys()],
      signals.map((signal) => signal.id),
    ),
  );
  const known = (serie: Candidate) => KNOWN_SERIES.includes(serie.slug);
  // Dividir por la raíz evita que gane siempre quien acumula más géneros.
  const score = (serie: Candidate) =>
    serie.genres.reduce((sum, genre) => sum + (weights.get(genre) ?? 0), 0) / Math.sqrt(serie.genres.length || 1);
  const matches = candidates
    .map((serie) => ({ serie, score: score(serie) }))
    .filter((match) => match.score > 0)
    // El orden es estable: en los empates se conserva el general.
    .sort((a, b) => b.score - a.score || Number(known(b.serie)) - Number(known(a.serie)));
  const personal = matches.length > 0;

  let picks: Proposal[];
  let pool: Proposal[];
  if (personal) {
    picks = matches.map(({ serie }) => ({ ...serie, reason: reasonFor(serie, signals, weights) }));
    // El corte va por puntuación, no por posición: lo que hagan otros Usuarios
    // no mete ni saca candidatas a media tarde.
    const cut = matches[Math.min(PERSONAL_POOL, matches.length) - 1].score;
    pool = picks.slice(0, matches.filter((match) => match.score >= cut).length);
  } else {
    picks = candidates.filter((serie) => known(serie) || serie.popularity > 0);
    pool = picks;
  }

  // Entre las conocidas si hay: ese conjunto no cambia cuando alguien sigue otra
  // Serie a media tarde. El grupo personal ya es estable, y con una sola conocida
  // saldría la misma todos los días: ahí hacen falta dos.
  const knownPool = pool.filter(known);
  const day = new Date(now).toISOString().slice(0, 10);
  const seed = personal ? `${day}:${userId}` : day;
  const [featured] = [...(knownPool.length > (personal ? 1 : 0) ? knownPool : pool)].sort((a, b) =>
    dailyRank(seed, a.slug).localeCompare(dailyRank(seed, b.slug)),
  );
  if (!featured) return null;
  const first = await firstChapter(featured);
  return {
    // La sincronización puede haber traído sinopsis y géneros nuevos.
    featured: { ...featured, ...first?.series },
    reason:
      featured.reason ?? (featured.popularity > 0 ? "En Suki ya hay quien la sigue o la lee" : "Una Serie muy conocida"),
    first,
    recommended: picks.filter((serie) => serie !== featured).slice(0, RECOMMENDED_SIZE),
  };
}
