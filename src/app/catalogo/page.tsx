import { buttonVariants, linkVariants } from "@heroui/styles";
import type { Metadata } from "next";
import NextLink from "next/link";

import { CatalogSearch } from "@/components/catalog-search";
import { GenreFilter } from "@/components/genre-filter";
import { EmptyCard, EmptyCatalog, SeriesItem } from "@/components/series-item";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { StatusFilter } from "@/components/status-filter";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { genreLabel } from "@/lib/format";
import { normalizeTitle } from "@/lib/normalize";
import { catalogStats, loadSeries } from "@/lib/series-list";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 48;
const ALLOWED_STATUSES = ["ongoing", "completed", "hiatus", "cancelled"] as const;

// ponytail: los géneros se piden por petición, sin caché: son una consulta de
// microsegundos y así nunca quedan congelados con los de otra pasada (medido: un
// test sembraba Romance y la página seguía mostrando solo Acción).
async function loadGenres(): Promise<string[]> {
  const rows = await prisma.$queryRaw<Array<{ genre: string }>>`
    SELECT g AS genre FROM "series", unnest("genres") AS g
    WHERE "deletedAt" IS NULL
    GROUP BY g ORDER BY count(*) DESC, g ASC
  `;
  return rows.map((row) => row.genre);
}

// Solo se indexan el Catálogo y sus páginas: cada filtro o búsqueda repite contenido.
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const params = await searchParams;
  const filtered = [params.q, params.genre, params.status].some((value) => [value ?? []].flat().some(Boolean));
  const requested = Math.max(1, Math.trunc(Number([params.page ?? []].flat()[0])) || 1);
  // Una página fuera de rango muestra la última: el título y el canonical dicen la misma.
  const page = filtered
    ? requested
    : Math.min(requested, Math.max(1, Math.ceil((await catalogStats()).total / PAGE_SIZE)));
  return {
    title: page > 1 ? `Catálogo, página ${page}` : "Catálogo de Series en español",
    description: "Todas las Series de Suki en español. Busca por título o filtra por género y estado.",
    ...(filtered
      ? { robots: { index: false } }
      : { alternates: { canonical: page > 1 ? `/catalogo?page=${page}` : "/catalogo" } }),
  };
}

export default async function CatalogPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string | string[];
    genre?: string | string[];
    status?: string | string[];
    page?: string | string[];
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
  const [genres, { total: catalogTotal }] = await Promise.all([loadGenres(), catalogStats()]);

  // Mismas reglas que GET /api/series (search.md + catalog.md): todos los
  // términos como substring, OR dentro del filtro y AND entre filtros.
  // #44: las Series retiradas no se ofrecen en ninguna vista pública.
  const conditions: Prisma.Sql[] = [Prisma.sql`s."deletedAt" IS NULL`];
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

  const [{ count }] = await prisma.$queryRaw<[{ count: bigint }]>`SELECT count(*) FROM "series" s ${where}`;
  const total = Number(count);
  // Una página fuera de rango o ilegible cae en la más cercana que existe.
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const requested = Math.trunc(Number([params.page ?? []].flat()[0])) || 1;
  const page = Math.min(Math.max(requested, 1), pages);
  const items = await loadSeries(where, PAGE_SIZE, orderBy, (page - 1) * PAGE_SIZE);
  const now = Date.now();

  function pageHref(target: number) {
    const query = new URLSearchParams();
    if (q) query.set("q", q);
    for (const genre of selected) query.append("genre", genre);
    for (const value of statuses) query.append("status", value);
    if (target > 1) query.set("page", String(target));
    const qs = query.toString();
    return qs ? `/catalogo?${qs}` : "/catalogo";
  }

  const heading = !filtering
    ? "Todas las Series"
    : terms.length > 0
      ? `Resultados para «${q.trim()}»`
      : selected.length > 0
        ? anyOf.format(selected.map(genreLabel))
        : anyOf.format(statuses.map(statusLabel));

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader current="catalogo" />

      <main
        id="contenido"
        className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-10 pt-8 pb-16 sm:pt-10"
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-baseline justify-between gap-4 px-4 sm:px-6">
            <h1 className="text-3xl font-semibold tracking-tight">Catálogo</h1>
            {catalogTotal > 0 ? (
              <p className="text-sm text-muted tabular-nums">{seriesCount(catalogTotal)}</p>
            ) : null}
          </div>
          {catalogTotal > 0 ? (
            <>
              <CatalogSearch />
              {genres.length > 0 ? (
                <GenreFilter
                  genres={genres.map((genre) => ({ id: genre, label: genreLabel(genre) }))}
                  selected={selected}
                />
              ) : null}
              <StatusFilter selected={statuses} />
            </>
          ) : null}
          {/* Anuncia el resultado al filtrar (WCAG 4.1.3). Vive aquí, fuera del contenido
              que cambia: una región viva recién montada no se anuncia de forma fiable. */}
          <p role="status" className="sr-only">
            {filtering ? `${seriesCount(total)}${describeCriteria(q, selected, statuses)}` : ""}
          </p>
        </div>

        {catalogTotal === 0 ? (
          <EmptyCatalog />
        ) : (
          <section aria-labelledby="results-title" className="flex flex-col gap-5 px-4 sm:px-6">
            {/* Sin criterios el h1 y su recuento ya lo dicen todo: el h2 queda para lectores. */}
            <div className={filtering ? "flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1" : "sr-only"}>
              <div className="flex flex-col gap-1">
                <h2 id="results-title" className="text-xl font-semibold tracking-tight text-balance">
                  {heading}
                </h2>
                {filtering ? <p className="text-sm text-muted tabular-nums">{seriesCount(total)}</p> : null}
              </div>
              {filtering ? (
                <NextLink href="/catalogo" className={link.base({ className: "text-sm underline underline-offset-4" })}>
                  Quitar filtros
                </NextLink>
              ) : null}
            </div>

            {items.length === 0 ? (
              <EmptyCard
                level={3}
                title={terms.length > 0 ? "Ninguna Serie coincide" : "Ninguna Serie con esos filtros"}
                description={
                  terms.length > 0
                    ? "Prueba con otras palabras o quita los filtros."
                    : "Prueba con otros filtros o quítalos."
                }
              />
            ) : (
              <ul className="grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-3 sm:gap-x-4 md:grid-cols-4 lg:grid-cols-6">
                {items.map((serie, index) => (
                  <li key={serie.slug}>
                    <SeriesItem serie={serie} now={now} eager={index < 4} />
                  </li>
                ))}
              </ul>
            )}

            {pages > 1 ? (
              <nav aria-label="Paginación" className="mt-4 flex items-center justify-center gap-4">
                {page > 1 ? (
                  <NextLink href={pageHref(page - 1)} className={buttonVariants({ variant: "secondary" })}>
                    Anterior
                  </NextLink>
                ) : null}
                <span className="text-sm text-muted tabular-nums">{`Página ${page} de ${pages}`}</span>
                {page < pages ? (
                  <NextLink href={pageHref(page + 1)} className={buttonVariants({ variant: "secondary" })}>
                    Siguiente
                  </NextLink>
                ) : null}
              </nav>
            ) : null}
          </section>
        )}
      </main>
      <SiteFooter />
    </div>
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

function statusLabel(value: string): string {
  return STATUS_FILTER_LABEL[value] ?? value;
}

/** « de Acción o Romance», « que coinciden con «academia»»: el criterio en palabras. */
function describeCriteria(q: string, genres: string[], statuses: string[]): string {
  const parts: string[] = [];
  if (q.trim()) parts.push(`que coinciden con «${q.trim()}»`);
  if (genres.length > 0) parts.push(`de ${anyOf.format(genres.map(genreLabel))}`);
  if (statuses.length > 0) parts.push(anyOf.format(statuses.map(statusLabel)));
  return parts.length > 0 ? ` ${parts.join(", ")}` : "";
}

/** «1 Serie», «896 Series»: el singular del GLOSSARY. */
function seriesCount(total: number): string {
  return total === 1 ? "1 Serie" : `${total} Series`;
}
