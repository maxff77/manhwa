import { Card } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import type { Metadata } from "next";
import NextLink from "next/link";

import { CoverCard } from "@/components/cover-card";
import { NewCollection } from "@/components/new-collection";
import { SiteHeader } from "@/components/site-header";
import { prisma } from "@/lib/db";
import { STATUS_LABEL, chapterNumber } from "@/lib/format";
import { getSession } from "@/lib/session";

// Por petición: la Biblioteca es del Usuario y el service worker del shell
// offline la cachea con stale-while-revalidate (v1.md §Biblioteca).
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Biblioteca" };

type FollowRow = {
  slug: string;
  title: string;
  coverUrl: string | null;
  status: string;
  number: number | null;
};

/** Seguimientos del Usuario con el Capítulo de su Progreso, si lo hay (#30). */
function loadFollows(userId: string): Promise<FollowRow[]> {
  return prisma.$queryRaw<FollowRow[]>`
    SELECT s."slug", s."title", s."coverSourceUrl" AS "coverUrl", s."status"::text AS "status",
           ch."number"
    FROM "follows" f
    JOIN "series" s ON s."id" = f."seriesId"
    LEFT JOIN "progress" p ON p."userId" = f."userId" AND p."seriesId" = f."seriesId"
    LEFT JOIN "chapters" ch ON ch."id" = p."chapterId"
    WHERE f."userId" = ${userId} AND s."deletedAt" IS NULL
    ORDER BY f."createdAt" DESC
  `;
}

type CollectionRow = {
  id: string;
  name: string;
  count: number;
  covers: string[];
};

/** Colecciones del Usuario con las portadas de sus primeras cuatro Series visibles (#45). */
async function loadCollections(userId: string): Promise<CollectionRow[]> {
  const rows = await prisma.$queryRaw<Array<{ id: string; name: string; count: bigint; covers: string[] }>>`
    SELECT c."id", c."name",
           (SELECT count(*) FROM "collection_series" cs
              JOIN "series" s ON s."id" = cs."seriesId"
             WHERE cs."collectionId" = c."id" AND s."deletedAt" IS NULL) AS "count",
           COALESCE((SELECT array_agg(s."coverSourceUrl") FROM (
              SELECT s2."coverSourceUrl" FROM "collection_series" cs2
                JOIN "series" s2 ON s2."id" = cs2."seriesId"
               WHERE cs2."collectionId" = c."id" AND s2."deletedAt" IS NULL
               ORDER BY cs2."position" ASC LIMIT 4
           ) s), ARRAY[]::text[]) AS "covers"
    FROM "collections" c
    WHERE c."userId" = ${userId}
    ORDER BY c."createdAt" DESC
  `;
  return rows.map((row) => ({ ...row, count: Number(row.count) }));
}

export default async function BibliotecaPage() {
  const session = await getSession();
  const [follows, collections] = session
    ? await Promise.all([loadFollows(session.user.id), loadCollections(session.user.id)])
    : [[], []];

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader back={{ href: "/", label: "Catálogo" }} />
      <main
        id="contenido"
        className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 pt-8 pb-16 sm:px-6 sm:pt-10"
      >
        <h1 className="text-3xl font-semibold tracking-tight">Biblioteca</h1>
        {session ? (
          <section aria-labelledby="colecciones-title" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="colecciones-title" className="text-xl font-semibold tracking-tight">
                Colecciones
              </h2>
              {collections.length > 0 ? <NewCollection /> : null}
            </div>
            {collections.length === 0 ? (
              <Card className="max-w-xl">
                <Card.Header>
                  <h3 className="text-sm leading-6 font-medium text-foreground">
                    Crear tu primera Colección
                  </h3>
                  <Card.Description>
                    Agrupa Series en listas con nombre, sin seguirlas.
                  </Card.Description>
                </Card.Header>
                <Card.Footer>
                  <NewCollection />
                </Card.Footer>
              </Card>
            ) : (
              <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-4 md:grid-cols-4 lg:grid-cols-6">
                {collections.map((row, index) => (
                  <li key={row.id}>
                    <CollectionItem row={row} eager={index < 4} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}
        {session ? (
          <h2 className="text-xl font-semibold tracking-tight">Seguimientos</h2>
        ) : null}
        {!session ? (
          <Card className="max-w-xl">
            <Card.Header>
              <h2 className="text-sm leading-6 font-medium text-foreground">
                Entra para ver tu Biblioteca
              </h2>
              <Card.Description>
                Tus Seguimientos y tu Progreso te esperan en cualquier dispositivo.
              </Card.Description>
            </Card.Header>
            <Card.Footer>
              <NextLink
                href="/entrar?next=/biblioteca"
                className={buttonVariants({ size: "lg" })}
              >
                Entrar
              </NextLink>
            </Card.Footer>
          </Card>
        ) : follows.length === 0 ? (
          <Card className="max-w-xl">
            <Card.Header>
              <h2 className="text-sm leading-6 font-medium text-foreground">
                Aún no sigues ninguna Serie
              </h2>
              <Card.Description>
                Sigue una Serie desde su página para tenerla aquí con tu Progreso.
              </Card.Description>
            </Card.Header>
            <Card.Footer>
              <NextLink href="/" className={buttonVariants({ size: "lg" })}>
                Explorar el Catálogo
              </NextLink>
            </Card.Footer>
          </Card>
        ) : (
          <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-4 md:grid-cols-4 lg:grid-cols-6">
            {follows.map((row, index) => (
              <li key={row.slug}>
                <FollowItem row={row} eager={index < 4} />
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}

/** Tarjeta de Colección: mosaico 2×2 con las primeras cuatro portadas visibles (#45). */
function CollectionItem({ row, eager }: { row: CollectionRow; eager: boolean }) {
  return (
    <NextLink
      data-testid={`coleccion-${row.id}`}
      href={`/biblioteca/colecciones/${row.id}`}
      className="group flex flex-col gap-2 rounded-lg text-foreground no-underline outline-none focus-visible:status-focused"
    >
      <div className="grid aspect-square grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden rounded-lg bg-surface-tertiary">
        {row.covers.length === 0 ? (
          <span aria-hidden="true" className="col-span-2 row-span-2 grid place-items-center text-muted">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="size-8">
              <path d="M4 5h7v7H4zM13 5h7v7h-7zM4 14h7v5H4zM13 14h7v5h-7z" strokeLinejoin="round" />
            </svg>
          </span>
        ) : (
          Array.from({ length: 4 }, (_, i) =>
            row.covers[i] ? (
              <img
                key={i}
                alt=""
                src={row.covers[i]}
                loading={eager ? "eager" : "lazy"}
                decoding="async"
                referrerPolicy="no-referrer"
                className="size-full object-cover"
              />
            ) : (
              <span key={i} aria-hidden="true" className="bg-surface-secondary" />
            ),
          )
        )}
      </div>
      <span className="line-clamp-2 min-h-[2lh] text-sm leading-snug font-medium group-hover:underline group-hover:underline-offset-2">
        {row.name}
      </span>
      <span className="text-xs text-muted tabular-nums">
        {row.count === 1 ? "1 Serie" : `${row.count} Series`}
      </span>
    </NextLink>
  );
}

function FollowItem({ row, eager }: { row: FollowRow; eager: boolean }) {
  const chapter =
    row.number === null ? null : `Capítulo ${chapterNumber.format(row.number)}`;
  return (
    <CoverCard
      testId={`biblioteca-${row.slug}`}
      href={`/series/${row.slug}`}
      title={row.title}
      coverUrl={row.coverUrl}
      chapter={chapter}
      eager={eager}
    >
      <span className="text-xs text-muted">
        {STATUS_LABEL[row.status] ?? row.status}
      </span>
    </CoverCard>
  );
}
