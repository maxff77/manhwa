import { Card, Chip } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import type { Metadata } from "next";
import NextLink from "next/link";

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
    WHERE f."userId" = ${userId}
    ORDER BY f."createdAt" DESC
  `;
}

export default async function BibliotecaPage() {
  const session = await getSession();
  const follows = session ? await loadFollows(session.user.id) : [];

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader back={{ href: "/", label: "Catálogo" }} />
      <main
        id="contenido"
        className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 pt-8 pb-16 sm:px-6 sm:pt-10"
      >
        <h1 className="text-3xl font-semibold tracking-tight">Biblioteca</h1>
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

function FollowItem({ row, eager }: { row: FollowRow; eager: boolean }) {
  const chapter =
    row.number === null ? null : `Capítulo ${chapterNumber.format(row.number)}`;
  return (
    <NextLink
      data-testid={`biblioteca-${row.slug}`}
      href={`/series/${row.slug}`}
      className="group flex flex-col gap-2 rounded-lg text-foreground no-underline outline-none focus-visible:status-focused"
    >
      <div className="relative aspect-2/3 overflow-hidden rounded-lg bg-surface-tertiary">
        {row.coverUrl ? (
          <img
            alt=""
            src={row.coverUrl}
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
            {row.title.replace(/^[^\p{L}\p{N}]+/u, "").charAt(0) || "?"}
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
      <span className="line-clamp-2 min-h-[2lh] text-sm leading-snug font-medium group-hover:underline group-hover:underline-offset-2">
        {row.title}
      </span>
      <span className="text-xs text-muted">
        {STATUS_LABEL[row.status] ?? row.status}
      </span>
    </NextLink>
  );
}
