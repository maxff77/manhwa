import { ProgressBar } from "@heroui/react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { CoverCard } from "@/components/cover-card";
import { FeaturedSeries } from "@/components/featured-series";
import { Rail } from "@/components/rail";
import { EmptyCatalog, SeriesItem } from "@/components/series-item";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { prisma } from "@/lib/db";
import { loadFeatured } from "@/lib/featured";
import { chapterNumber } from "@/lib/format";
import { ownCovers } from "@/lib/image-url";
import { catalogStats, loadSeries, type SeriesRow } from "@/lib/series-list";
import { pendingTastes } from "@/lib/tastes";
import { Prisma } from "@/generated/prisma/client";
import { getSession } from "@/lib/session";

// Render por petición: sin esto Next prerenderiza la home en el build con la
// base del build (.env) y sirve ese HTML aunque el runtime apunte a otra base
// (medido: la home mostraba Series de desarrollo con la base de test vacía).
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { absolute: "Suki: leer manhwa en español" },
  description: "Lee manhwa en español en Suki: los últimos Capítulos, tu Biblioteca y lectura sin conexión.",
  alternates: { canonical: "/" },
};

const LATEST_SIZE = 20;
const CONTINUE_SIZE = 10;

// ponytail: caché de datos por proceso con TTL de 60 s (catalog.md), solo para
// «Últimos capítulos».
// Descartado medido: ISR (`revalidate`) hornea el HTML del build con la base del
// build y lo sirve aunque el runtime apunte a otra; `unstable_cache` persiste en
// disco entre corridas. Esta caché muere con el proceso.
// La entrada guarda la huella del Catálogo (Series + último Capítulo): si cambia,
// se descarta antes del TTL. Sin ella un test que siembra tras otro veía la lista
// del anterior, y en producción un Capítulo nuevo tardaría hasta 60 s de más.
const HOME_TTL_MS = 60_000;
let latestCache: { items: SeriesRow[]; fingerprint: string; expiresAt: number } | null = null;

/** «Últimos capítulos». #44: las Series retiradas no se ofrecen en ninguna vista pública. */
async function loadLatest(fingerprint: string): Promise<SeriesRow[]> {
  if (!latestCache || latestCache.expiresAt <= Date.now() || latestCache.fingerprint !== fingerprint) {
    const items = await loadSeries(Prisma.sql`WHERE s."deletedAt" IS NULL`, LATEST_SIZE);
    latestCache = { items, fingerprint, expiresAt: Date.now() + HOME_TTL_MS };
  }
  return latestCache.items;
}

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
           CASE WHEN r."chapterId" IS NULL
                THEN (SELECT count(*)::int FROM "pages" pg
                       WHERE pg."chapterId" = cur."id" AND NOT pg."hidden" AND pg."position" < p."page") END AS "page",
           CASE WHEN r."chapterId" IS NULL
                THEN (SELECT count(*)::int FROM "pages" pg WHERE pg."chapterId" = cur."id" AND NOT pg."hidden") END AS "total"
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
    WHERE p."userId" = ${userId} AND s."deletedAt" IS NULL
      AND (r."chapterId" IS NULL OR nxt."id" IS NOT NULL)
    ORDER BY p."updatedAt" DESC
    LIMIT ${CONTINUE_SIZE}
  `.then(ownCovers);
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  // Los enlaces antiguos con criterios (`/?genre=…`) viven ahora en el Catálogo.
  if (["q", "genre", "status"].some((key) => params[key] !== undefined)) {
    const query = new URLSearchParams(
      Object.entries(params).flatMap(([key, value]) => [value ?? []].flat().map((item) => [key, item])),
    );
    redirect(`/catalogo?${query}`);
  }
  const session = await getSession();
  // Usuario nuevo (email, Google o Discord): primero sus gustos (#91).
  if (session && (await pendingTastes(session.user.id))) redirect("/gustos");
  const stats = await catalogStats();
  const continuing = session ? await loadContinue(session.user.id) : [];
  const latest = stats.total > 0 ? await loadLatest(stats.fingerprint) : [];
  const now = Date.now();
  const picks = await loadFeatured(now, session?.user.id);

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader current="inicio" />

      <main
        id="contenido"
        className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-10 pt-8 pb-16 sm:pt-10"
      >
        <h1 className="px-4 text-3xl font-semibold tracking-tight sm:px-6">Inicio</h1>

        {continuing.length > 0 ? (
          <Rail title="Continúa leyendo">
            {continuing.map((row, index) => (
              <li key={row.slug} className="w-40 shrink-0 snap-start sm:w-48 lg:w-56">
                <ContinueItem row={row} eager={index < 3} />
              </li>
            ))}
          </Rail>
        ) : null}

        {picks ? <FeaturedSeries {...picks} /> : null}

        {picks && picks.recommended.length > 0 ? (
          <Rail title="Recomendadas">
            {picks.recommended.map((serie) => (
              <li key={serie.slug} className="w-40 shrink-0 snap-start sm:w-48 lg:w-56">
                <SeriesItem serie={serie} now={now} reason={serie.reason} />
              </li>
            ))}
          </Rail>
        ) : null}

        {stats.total === 0 ? (
          <EmptyCatalog />
        ) : (
          <Rail title="Últimos capítulos">
            {latest.map((serie, index) => (
              <li key={serie.slug} className="w-40 shrink-0 snap-start sm:w-48 lg:w-56">
                <SeriesItem serie={serie} now={now} eager={index < 3} />
              </li>
            ))}
          </Rail>
        )}
      </main>
      <SiteFooter />
    </div>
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
      status={row.status}
      chapter={chapter}
      // aria-hidden: la barra ya lleva «Página N de M» al nombre del enlace.
      detail={total > 0 ? <span aria-hidden="true">{`Página ${current} de ${total}`}</span> : null}
      eager={eager}
    >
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
          // Cabe en el hueco bajo la portada: el título queda a la misma altura
          // que en las tarjetas sin barra.
          className="-mt-3 -mb-2.5"
        >
          <ProgressBar.Track>
            <ProgressBar.Fill />
          </ProgressBar.Track>
        </ProgressBar>
      ) : null}
    </CoverCard>
  );
}
