import type { Metadata } from "next";
import { notFound } from "next/navigation";
import NextLink from "next/link";
import { SiteHeader } from "@/components/site-header";
import { prisma } from "@/lib/db";

// Por petición, sin caché (#48): el Progreso del dueño cambia mientras lee y
// una respuesta con datos de un Usuario no debe quedar en caché compartida.
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ shareId: string }> };

/** La Colección detrás de un enlace activo. Desactivada o inexistente → null. */
async function loadCollection(shareId: string) {
  return prisma.collection.findUnique({
    where: { shareId },
    select: { id: true, name: true, userId: true },
  });
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { shareId } = await params;
  const collection = await loadCollection(shareId);
  // Sin nombre visible del dueño: la vista previa solo nombra la Colección.
  return collection ? { title: collection.name } : {};
}

type PublicRow = { slug: string; title: string; coverUrl: string | null; number: number | null };

/** Series visibles en el orden curado, con el «Capítulo N» del dueño (#48). */
async function loadRows(collectionId: string, userId: string): Promise<PublicRow[]> {
  return prisma.$queryRaw<PublicRow[]>`
    SELECT s."slug", s."title", s."coverSourceUrl" AS "coverUrl", ch."number"
    FROM "collection_series" cs
    JOIN "series" s ON s."id" = cs."seriesId"
    LEFT JOIN "progress" p ON p."userId" = ${userId} AND p."seriesId" = s."id"
    LEFT JOIN "chapters" ch ON ch."id" = p."chapterId"
    WHERE cs."collectionId" = ${collectionId} AND s."deletedAt" IS NULL
    ORDER BY cs."position" ASC
  `;
}

/** Vista pública de una Colección compartida: solo lectura, sin sesión (#48). */
export default async function SharedCollectionPage({ params }: Params) {
  const { shareId } = await params;
  const collection = await loadCollection(shareId);
  if (!collection) notFound();

  const rows = await loadRows(collection.id, collection.userId);

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main
        id="contenido"
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 pt-8 pb-16 sm:px-6 sm:pt-10"
      >
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">{collection.name}</h1>
          <p className="text-sm text-muted tabular-nums">
            {rows.length === 1 ? "1 Serie" : `${rows.length} Series`}
          </p>
        </div>
        {rows.length === 0 ? (
          <p className="text-sm text-muted">Esta Colección aún no tiene Series.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {rows.map((row) => (
              <li key={row.slug} data-testid={`publica-${row.slug}`}>
                <NextLink
                  href={`/series/${row.slug}`}
                  className="flex items-center gap-3 rounded-lg bg-surface p-2 hover:bg-surface-secondary"
                >
                  <span className="relative aspect-2/3 w-10 shrink-0 overflow-hidden rounded-md bg-surface-tertiary">
                    {row.coverUrl ? (
                      <img
                        alt=""
                        src={row.coverUrl}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="size-full object-cover"
                      />
                    ) : null}
                  </span>
                  <span className="flex-1 text-sm font-medium">
                    {row.title}
                    {row.number !== null ? (
                      <span className="block text-xs text-muted tabular-nums">Capítulo {row.number}</span>
                    ) : null}
                  </span>
                </NextLink>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
