import { Card } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import type { Metadata } from "next";
import NextLink from "next/link";

import { CoverCard } from "@/components/cover-card";
import { DownloadsSection } from "@/components/downloads-section";
import { MiniDeck } from "@/components/mini-deck";
import { NewCollection } from "@/components/new-collection";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { type CollectionCard, loadCollectionCards } from "@/lib/collections";
import { prisma } from "@/lib/db";
import { ownCovers } from "@/lib/image-url";
import { chapterNumber } from "@/lib/format";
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
  `.then(ownCovers);
}

export default async function BibliotecaPage() {
  const session = await getSession();
  const [follows, collections] = session
    ? await Promise.all([loadFollows(session.user.id), loadCollectionCards(session.user.id)])
    : [[], []];

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader back={{ href: "/catalogo", label: "Catálogo" }} current="biblioteca" />
      <main
        id="contenido"
        className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 pt-8 pb-16 sm:px-6 sm:pt-10"
      >
        <h1 className="text-3xl font-semibold tracking-tight">Biblioteca</h1>
        {session ? (
          <section aria-labelledby="colecciones-title" className="flex flex-col gap-4">
            <h2 id="colecciones-title" className="text-xl font-semibold tracking-tight">
              Colecciones
            </h2>
            {collections.length === 0 ? (
              <Card className="max-w-xl flex-row items-center gap-5">
                {/* Mazo fantasma: enseña qué se va a crear. */}
                <MiniDeck covers={[]} ghost className="w-16 shrink-0" />
                <div className="flex flex-col gap-3">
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
                </div>
              </Card>
            ) : (
              <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-4 md:grid-cols-4 lg:grid-cols-6">
                <li>
                  <NewCollection tile />
                </li>
                {collections.map((row, index) => (
                  <li key={row.id}>
                    <CollectionItem row={row} eager={index < 4} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}
        {/* Descargas (#34): estado local del dispositivo, se lee en el cliente.
            Va antes de Seguimientos para que el ancla #descargas de la página
            «Sin conexión» caiga en una sección que existe. */}
        {session ? <DownloadsSection /> : null}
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
              <NextLink href="/catalogo" className={buttonVariants({ size: "lg" })}>
                Explorar el Catálogo
              </NextLink>
            </Card.Footer>
          </Card>
        ) : (
          <ul className="grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-3 sm:gap-x-4 md:grid-cols-4 lg:grid-cols-6">
            {follows.map((row, index) => (
              <li key={row.slug}>
                <FollowItem row={row} eager={index < 4} />
              </li>
            ))}
          </ul>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

/** Tarjeta de Colección: mini-mazo con sus primeras portadas visibles, como una portada de Seguimientos (#49). */
function CollectionItem({ row, eager }: { row: CollectionCard; eager: boolean }) {
  return (
    <NextLink
      data-testid={`coleccion-${row.id}`}
      href={`/biblioteca/colecciones/${row.id}`}
      className="group flex flex-col gap-2 rounded-lg text-foreground no-underline outline-none focus-visible:status-focused"
    >
      <MiniDeck
        covers={row.covers}
        eager={eager}
        className="transition-[scale] duration-160 ease-[cubic-bezier(0.23,1,0.32,1)] group-active:scale-[0.98] motion-reduce:transition-none"
      />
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
    row.number === null ? "Sin empezar" : `Capítulo ${chapterNumber.format(row.number)}`;
  return (
    <CoverCard
      testId={`biblioteca-${row.slug}`}
      href={`/series/${row.slug}`}
      title={row.title}
      coverUrl={row.coverUrl}
      status={row.status}
      chapter={chapter}
      eager={eager}
    />
  );
}
