import { Card, Chip, ProgressBar } from "@heroui/react";
import { linkVariants } from "@heroui/styles";
import NextLink from "next/link";

import { CatalogSearch } from "@/components/catalog-search";
import { GenreFilter } from "@/components/genre-filter";
import { Rail } from "@/components/rail";
import { StatusFilter } from "@/components/status-filter";
import { SiteHeader } from "@/components/site-header";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { STATUS_LABEL, chapterNumber, genreLabel, timeAgo } from "@/lib/format";
import { normalizeTitle } from "@/lib/normalize";
import { getSession } from "@/lib/session";

// Render por petición: sin esto Next prerenderiza la home en el build con la
// base del build (.env) y sirve ese HTML aunque el runtime apunte a otra base
// (medido: la home mostraba Series de desarrollo con la base de test vacía).
export const dynamic = "force-dynamic";

type SeriesRow = {
  slug: string;
  title: string;
  coverUrl: string | null;
  status: string;
  latestNumber: number | null;
  latestAt: Date | null;
};

const LATEST_SIZE = 20;
const RAIL_SIZE = 12;
const RAIL_GENRES = 3;
const FILTER_LIMIT = 50;
const CONTINUE_SIZE = 10;

/** Series ordenadas por su último Capítulo; `where` filtra sobre `s`. */
function loadSeries(
  where: Prisma.Sql,
  limit: number,
  orderBy: Prisma.Sql = Prisma.sql`c."publishedAt" DESC NULLS LAST, s."titleNormalized" ASC, s."id" ASC`,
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
    LIMIT ${limit}
  `;
}

type Shelves = {
  latest: SeriesRow[];
  rails: Array<{ genre: string; items: SeriesRow[] }>;
};

/**
 * «Últimos capítulos» y un carril por cada género grande. Cada carril excluye
 * las Series ya mostradas: Acción cubre el 85 % del Catálogo y, sin esto, su
 * carril repetía casi entero el de «Últimos capítulos».
 */
async function loadShelves(genres: string[]): Promise<Shelves> {
  const latest = await loadSeries(Prisma.empty, LATEST_SIZE);
  const shown = latest.map((serie) => serie.slug);
  const rails: Shelves["rails"] = [];
  for (const genre of genres.slice(0, RAIL_GENRES)) {
    const items = await loadSeries(
      Prisma.sql`WHERE ${genre} = ANY(s."genres") AND s."slug" <> ALL(${shown}::text[])`,
      RAIL_SIZE,
    );
    shown.push(...items.map((serie) => serie.slug));
    if (items.length > 0) rails.push({ genre, items });
  }
  return { latest, rails };
}

// ponytail: caché de datos por proceso con TTL de 60 s (catalog.md), solo para
// las secciones públicas sin filtros. Una vista filtrada por género se resuelve
// por petición: es una navegación distinta, no la home cacheada.
// Descartado medido: ISR (`revalidate`) hornea el HTML del build con la base del
// build y lo sirve aunque el runtime apunte a otra; `unstable_cache` persiste en
// disco entre corridas. Esta caché muere con el proceso.
// La entrada guarda la huella del Catálogo (Series + último Capítulo): si cambia,
// se descarta antes del TTL. Sin ella un test que siembra tras otro veía la lista
// del anterior, y en producción un Capítulo nuevo tardaría hasta 60 s de más.
const HOME_TTL_MS = 60_000;
let shelvesCache: { shelves: Shelves; fingerprint: string; expiresAt: number } | null = null;

type ContinueRow = {
  slug: string;
  title: string;
  coverUrl: string | null;
  status: string;
  externalId: string;
  number: number;
  /** null (con `total`): es el Capítulo ofrecido tras el Leído, sin empezar ni barra. */
  page: number | null;
  total: number | null;
};

/**
 * «Continúa leyendo» (#29, #39, #43): por cada Progreso del Usuario, en orden de
 * `Progress.updatedAt` descendente, su Capítulo; si ya está Leído, el primer
 * Capítulo posterior de la Serie que no esté Leído (decidido por el usuario el
 * 2026-12-01: marcar el ofrecido mueve la tarjeta), y si no hay ninguno la Serie
 * está al día y no aparece. El LIMIT va después de ese filtro: las Series al
 * día no ocupan lugares. Se resuelve por petición (catalog.md).
 */
function loadContinue(userId: string): Promise<ContinueRow[]> {
  // ponytail: el total de Páginas del Capítulo no Leído se cuenta por petición
  // (un COUNT por tarjeta, 10 como mucho), no se guarda (#38). Guardarlo en
  // Chapter si la home se vuelve lenta.
  return prisma.$queryRaw<ContinueRow[]>`
    SELECT s."slug", s."title", s."coverSourceUrl" AS "coverUrl", s."status"::text AS "status",
           COALESCE(nxt."externalId", cur."externalId") AS "externalId",
           COALESCE(nxt."number", cur."number") AS "number",
           CASE WHEN r."chapterId" IS NULL THEN p."page" END AS "page",
           CASE WHEN r."chapterId" IS NULL
                THEN (SELECT count(*)::int FROM "pages" pg WHERE pg."chapterId" = cur."id") END AS "total"
    FROM "progress" p
    JOIN "series" s ON s."id" = p."seriesId"
    JOIN "chapters" cur ON cur."id" = p."chapterId"
    LEFT JOIN "chapter_reads" r ON r."userId" = p."userId" AND r."chapterId" = p."chapterId"
    LEFT JOIN LATERAL (
      SELECT ch."id", ch."externalId", ch."number" FROM "chapters" ch
      WHERE ch."seriesId" = p."seriesId" AND ch."number" > cur."number"
        AND NOT EXISTS (
          SELECT 1 FROM "chapter_reads" cr WHERE cr."userId" = p."userId" AND cr."chapterId" = ch."id"
        )
      ORDER BY ch."number" ASC, ch."id" ASC
      LIMIT 1
    ) nxt ON r."chapterId" IS NOT NULL
    WHERE p."userId" = ${userId} AND (r."chapterId" IS NULL OR nxt."id" IS NOT NULL)
    ORDER BY p."updatedAt" DESC
    LIMIT ${CONTINUE_SIZE}
  `;
}

/** Huella barata del estado del Catálogo; también da el total de Series. */
async function catalogStats() {
  const [row] = await prisma.$queryRaw<Array<{ series: bigint; chapters: bigint; newest: Date | null }>>`
    SELECT (SELECT count(*) FROM "series") AS series,
           (SELECT count(*) FROM "chapters") AS chapters,
           (SELECT MAX("publishedAt") FROM "chapters") AS newest
  `;
  return {
    total: Number(row.series),
    fingerprint: `${row.series}:${row.chapters}:${row.newest?.getTime() ?? 0}`,
  };
}

// ponytail: los géneros se piden por petición, sin caché: son una consulta de
// microsegundos y así nunca quedan congelados con los de otra pasada (medido: un
// test sembraba Romance y la home seguía mostrando solo Acción).
async function loadGenres(): Promise<string[]> {
  const rows = await prisma.$queryRaw<Array<{ genre: string }>>`
    SELECT g AS genre FROM "series", unnest("genres") AS g
    GROUP BY g ORDER BY count(*) DESC, g ASC
  `;
  return rows.map((row) => row.genre);
}

const ALLOWED_STATUSES = ["ongoing", "completed", "hiatus", "cancelled"] as const;

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string | string[];
    genre?: string | string[];
    status?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const selected = [...new Set([params.genre ?? []].flat().filter(Boolean))];
  const q = ([params.q ?? []].flat()[0] ?? "").slice(0, 100);
  const terms = normalizeTitle(q).split(" ").filter(Boolean).slice(0, 8);
  const statuses = [...new Set([params.status ?? []].flat())].filter((value): value is string =>
    (ALLOWED_STATUSES as readonly string[]).includes(value),
  );
  const filtering = terms.length > 0 || selected.length > 0 || statuses.length > 0;
  const session = await getSession();
  const [genres, stats] = await Promise.all([loadGenres(), catalogStats()]);
  // «Continúa leyendo» solo con sesión y sin filtros: es la vista de inicio,
  // no un resultado de búsqueda (catalog.md).
  const continuing = session && !filtering ? await loadContinue(session.user.id) : [];

  let content: React.ReactNode;
  let status = "";
  if (stats.total === 0) {
    content = (
      <div className="px-4 sm:px-6">
        <EmptyCard title="El Catálogo está vacío" description="Vuelve pronto para descubrir Series." />
      </div>
    );
  } else if (filtering) {
    // Mismas reglas que GET /api/series (search.md + catalog.md): todos los
    // términos como substring, OR dentro del filtro y AND entre filtros.
    const conditions: Prisma.Sql[] = [];
    for (const term of terms) {
      const pattern = `%${term.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
      conditions.push(
        Prisma.sql`(s."titleNormalized" LIKE ${pattern} OR s."originalTitleNormalized" LIKE ${pattern})`,
      );
    }
    if (selected.length > 0) conditions.push(Prisma.sql`s."genres" && ${selected}::text[]`);
    if (statuses.length > 0) {
      const upper = statuses.map((value) => value.toUpperCase());
      conditions.push(Prisma.sql`s."status"::text = ANY(${upper}::text[])`);
    }
    const where = Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}`;
    // search.md §Orden: en modo búsqueda manda la relevancia (exacto > prefijo > resto);
    // sin términos, el catálogo ordena por último Capítulo. El prefijo escapa % _ \ igual que los términos.
    const normalizedQ = normalizeTitle(q);
    const prefix = `${normalizedQ.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
    const orderBy =
      terms.length > 0
        ? Prisma.sql`CASE WHEN s."titleNormalized" = ${normalizedQ}
                              OR s."originalTitleNormalized" = ${normalizedQ} THEN 0
                         WHEN s."titleNormalized" LIKE ${prefix}
                              OR s."originalTitleNormalized" LIKE ${prefix} THEN 1
                         ELSE 2 END,
                     s."titleNormalized" ASC, s."id" ASC`
        : undefined;
    const [items, [{ count }]] = await Promise.all([
      loadSeries(where, FILTER_LIMIT, orderBy),
      prisma.$queryRaw<[{ count: bigint }]>`SELECT count(*) FROM "series" s ${where}`,
    ]);
    content = (
      <Results
        selected={selected}
        q={terms.length > 0 ? q : ""}
        statuses={statuses}
        items={items}
        total={Number(count)}
      />
    );
    status = `${seriesCount(Number(count))}${describeCriteria(q, selected, statuses)}`;
  } else {
    if (
      !shelvesCache ||
      shelvesCache.expiresAt <= Date.now() ||
      shelvesCache.fingerprint !== stats.fingerprint
    ) {
      shelvesCache = {
        shelves: await loadShelves(genres),
        fingerprint: stats.fingerprint,
        expiresAt: Date.now() + HOME_TTL_MS,
      };
    }
    content = <ShelvesView shelves={shelvesCache.shelves} />;
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />

      <main
        id="contenido"
        className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-10 pt-8 pb-16 sm:pt-10"
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-baseline justify-between gap-4 px-4 sm:px-6">
            <h1 className="text-3xl font-semibold tracking-tight">Catálogo</h1>
            {stats.total > 0 ? (
              <p className="text-sm text-muted tabular-nums">{seriesCount(stats.total)}</p>
            ) : null}
          </div>
          <CatalogSearch />
          {genres.length > 0 ? (
            <GenreFilter
              genres={genres.map((genre) => ({ id: genre, label: genreLabel(genre) }))}
              selected={selected}
            />
          ) : null}
          <StatusFilter selected={statuses} />
          {/* Anuncia el resultado al filtrar (WCAG 4.1.3). Vive aquí, fuera del contenido
              que cambia: una región viva recién montada no se anuncia de forma fiable. */}
          <p role="status" className="sr-only">
            {status}
          </p>
        </div>

        {continuing.length > 0 ? (
          <Rail title="Continúa leyendo">
            {continuing.map((row, index) => (
              <li key={row.slug} className="w-40 shrink-0 snap-start sm:w-48 lg:w-56">
                <ContinueItem row={row} eager={index < 3} />
              </li>
            ))}
          </Rail>
        ) : null}

        {content}
      </main>
    </div>
  );
}

function ShelvesView({ shelves }: { shelves: Shelves }) {
  const now = Date.now();
  return (
    <>
      <Rail title="Últimos capítulos">
        {shelves.latest.map((serie, index) => (
          <li key={serie.slug} className="w-40 shrink-0 snap-start sm:w-48 lg:w-56">
            <SeriesItem serie={serie} now={now} eager={index < 3} />
          </li>
        ))}
      </Rail>
      {shelves.rails.map(({ genre, items }) => (
        <Rail
          key={genre}
          title={genreLabel(genre)}
          moreHref={`/?${new URLSearchParams({ genre })}`}
        >
          {items.map((serie) => (
            <li key={serie.slug} className="w-36 shrink-0 snap-start sm:w-40">
              <SeriesItem serie={serie} now={now} />
            </li>
          ))}
        </Rail>
      ))}
    </>
  );
}

const anyOf = new Intl.ListFormat("es", { type: "disjunction" });
const link = linkVariants();

const STATUS_FILTER_LABEL: Record<string, string> = {
  ongoing: "En emisión",
  completed: "Completada",
  hiatus: "En pausa",
  cancelled: "Cancelada",
};

/** « de Acción o Romance», « que coinciden con «academia»»: el criterio en palabras. */
function describeCriteria(q: string, genres: string[], statuses: string[]): string {
  const parts: string[] = [];
  if (q.trim()) parts.push(`que coinciden con «${q.trim()}»`);
  if (genres.length > 0) parts.push(`de ${anyOf.format(genres.map(genreLabel))}`);
  if (statuses.length > 0) {
    parts.push(anyOf.format(statuses.map((value) => STATUS_FILTER_LABEL[value] ?? value)));
  }
  return parts.length > 0 ? ` ${parts.join(", ")}` : "";
}

function Results({
  selected,
  q,
  statuses,
  items,
  total,
}: {
  selected: string[];
  q: string;
  statuses: string[];
  items: SeriesRow[];
  total: number;
}) {
  const now = Date.now();
  const heading =
    q.trim()
      ? `Resultados para «${q.trim()}»`
      : selected.length > 0
        ? anyOf.format(selected.map(genreLabel))
        : anyOf.format(statuses.map((value) => STATUS_FILTER_LABEL[value] ?? value));
  return (
    <section aria-labelledby="results-title" className="flex flex-col gap-5 px-4 sm:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex flex-col gap-1">
          <h2 id="results-title" className="text-xl font-semibold tracking-tight text-balance">
            {heading}
          </h2>
          <p className="text-sm text-muted tabular-nums">
            {seriesCount(total)}
            {/* El texto nombra el orden real de la rejilla: relevancia al buscar,
                último Capítulo cuando solo hay filtros (search.md / catalog.md). */}
            {total > items.length
              ? q.trim()
                ? ` · las ${items.length} más relevantes`
                : ` · las ${items.length} con Capítulo más reciente`
              : null}
          </p>
        </div>
        <NextLink href="/" className={link.base({ className: "text-sm underline underline-offset-4" })}>
          Quitar filtros
        </NextLink>
      </div>

      {items.length === 0 ? (
        <EmptyCard
          level={3}
          title={q.trim() ? "Ninguna Serie coincide" : "Ninguna Serie con esos filtros"}
          description={
            q.trim()
              ? "Prueba con otras palabras o quita los filtros."
              : "Prueba con otros filtros o quítalos."
          }
        />
      ) : (
        <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-4 md:grid-cols-4 lg:grid-cols-6">
          {items.map((serie, index) => (
            <li key={serie.slug}>
              <SeriesItem serie={serie} now={now} eager={index < 4} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function EmptyCard({
  title,
  description,
  level = 2,
}: {
  title: string;
  description: string;
  level?: 2 | 3;
}) {
  // Encabezado plano del nivel que toca: Card.Title impone h3 y su `render` no
  // funciona desde un server component. Dentro de los resultados cuelga de su h2.
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <Card className="max-w-xl">
      <Card.Header>
        <Heading className="text-sm leading-6 font-medium text-foreground">{title}</Heading>
        <Card.Description>{description}</Card.Description>
      </Card.Header>
    </Card>
  );
}

function SeriesItem({ serie, now, eager = false }: { serie: SeriesRow; now: number; eager?: boolean }) {
  const chapter =
    serie.latestNumber === null ? null : `Capítulo ${chapterNumber.format(serie.latestNumber)}`;
  return (
    <CoverCard
      // El slug es la identidad estable de la Serie: los flujos guardados anclan
      // por él en vez del nombre accesible, que lleva el Capítulo y «hace N días».
      testId={`serie-${serie.slug}`}
      href={`/series/${serie.slug}`}
      title={serie.title}
      coverUrl={serie.coverUrl}
      chapter={chapter}
      eager={eager}
    >
      <span className="text-xs text-muted">
        {chapter ? <span className="sr-only">{chapter}, </span> : null}
        {STATUS_LABEL[serie.status] ?? serie.status}
        {" · "}
        {chapter === null ? (
          "Sin Capítulos"
        ) : serie.latestAt ? (
          <time dateTime={serie.latestAt.toISOString()}>{timeAgo(serie.latestAt, now)}</time>
        ) : (
          "Sin fecha"
        )}
      </span>
    </CoverCard>
  );
}

/**
 * Tarjeta de «Continúa leyendo» (#39, #43): el Capítulo donde va el Usuario, no
 * el último publicado ni su fecha, y enlace directo al lector, que restaura la
 * Página guardada por su cuenta. Si ese Capítulo está Leído, el ofrecido en su
 * lugar no hereda esa Página (el lector solo restaura el Progreso de su mismo
 * Capítulo) y abre en la primera, salvo posición local del dispositivo.
 */
function ContinueItem({ row, eager }: { row: ContinueRow; eager: boolean }) {
  const chapter = `Capítulo ${chapterNumber.format(row.number)}`;
  // El lector solo escribe Progreso con el manifiesto cargado, que sincroniza
  // las Páginas; aun así `PUT /progress` no exige Páginas ni pone tope a
  // `page`. Sin Páginas no hay barra, y una Página fuera de rango se ve como
  // la última. El Capítulo ofrecido tras el Leído no lleva barra (`total`
  // null): aún no empezó.
  const total = row.total ?? 0;
  const current = Math.min((row.page ?? 0) + 1, total);
  return (
    <CoverCard
      testId={`continuar-${row.slug}`}
      href={`/series/${row.slug}/capitulo/${row.externalId}`}
      title={row.title}
      coverUrl={row.coverUrl}
      chapter={chapter}
      eager={eager}
    >
      <span className="text-xs text-muted">
        <span className="sr-only">{chapter}, </span>
        {STATUS_LABEL[row.status] ?? row.status}
      </span>
      {total > 0 ? (
        // El avance va en aria-valuetext: al calcular el nombre del enlace desde
        // su contenido, Chrome toma el valor de la barra, no su aria-label
        // (medido: sin valueLabel la tarjeta se anunciaba «…Capítulo 2 30%»).
        <ProgressBar
          aria-label="Avance en el Capítulo"
          size="sm"
          value={current}
          maxValue={total}
          valueLabel={`Página ${current} de ${total}`}
        >
          <ProgressBar.Track>
            <ProgressBar.Fill />
          </ProgressBar.Track>
        </ProgressBar>
      ) : null}
    </CoverCard>
  );
}

function CoverCard({
  testId,
  href,
  title,
  coverUrl,
  chapter,
  eager,
  children,
}: {
  testId: string;
  href: string;
  title: string;
  coverUrl: string | null;
  chapter: string | null;
  eager: boolean;
  children: React.ReactNode;
}) {
  return (
    <NextLink
      data-testid={testId}
      href={href}
      className="group flex flex-col gap-2 rounded-lg text-foreground no-underline outline-none focus-visible:status-focused"
    >
      <div className="relative aspect-2/3 overflow-hidden rounded-lg bg-surface-tertiary">
        {coverUrl ? (
          <img
            alt=""
            src={coverUrl}
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            referrerPolicy="no-referrer"
            className="size-full object-cover transition-transform duration-200 ease-out group-hover:scale-[1.03] motion-reduce:transition-none"
          />
        ) : (
          <span
            aria-hidden="true"
            className="grid size-full place-items-center text-5xl font-semibold text-muted"
          >
            {title.replace(/^[^\p{L}\p{N}]+/u, "").charAt(0) || "?"}
          </span>
        )}
        {chapter ? (
          <Chip
            aria-hidden="true"
            color="accent"
            variant="primary"
            size="sm"
            className="absolute bottom-2 left-2 rounded-md tabular-nums"
          >
            {chapter}
          </Chip>
        ) : null}
      </div>
      {/* Dos líneas reservadas: la línea de estado queda alineada en todo el carril. */}
      <span className="line-clamp-2 min-h-[2lh] text-sm leading-snug font-medium group-hover:underline group-hover:underline-offset-2">
        {title}
      </span>
      {children}
    </NextLink>
  );
}

/** «1 Serie», «896 Series»: el singular del GLOSSARY. */
function seriesCount(total: number): string {
  return total === 1 ? "1 Serie" : `${total} Series`;
}
