import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { CollectionEditor, type CollectionSeriesRow } from "@/components/collection-editor";
import { SiteHeader } from "@/components/site-header";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/session";

// Por petición: la Colección es privada y cambia con cada mutación.
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  const session = await getSession();
  if (!session) return {};
  const collection = await prisma.collection.findFirst({
    where: { id, userId: session.user.id },
    select: { name: true },
  });
  return collection ? { title: collection.name } : {};
}

/** Filas de la Colección en el orden curado, con el hueco de las Series retiradas (#46). */
async function loadRows(collectionId: string, userId: string): Promise<CollectionSeriesRow[]> {
  const rows = await prisma.$queryRaw<
    Array<{
      id: string;
      slug: string;
      title: string;
      coverUrl: string | null;
      number: number | null;
      unavailable: boolean;
    }>
  >`
    SELECT s."id", s."slug", s."title", s."coverSourceUrl" AS "coverUrl",
           ch."number", (s."deletedAt" IS NOT NULL) AS "unavailable"
    FROM "collection_series" cs
    JOIN "series" s ON s."id" = cs."seriesId"
    LEFT JOIN "progress" p ON p."userId" = ${userId} AND p."seriesId" = s."id"
    LEFT JOIN "chapters" ch ON ch."id" = p."chapterId"
    WHERE cs."collectionId" = ${collectionId}
    ORDER BY cs."position" ASC
  `;
  return rows.map((row) => ({
    ...row,
    // El hueco no ofrece título ni portada: solo «Serie no disponible».
    slug: row.unavailable ? null : row.slug,
    title: row.unavailable ? null : row.title,
    coverUrl: row.unavailable ? null : row.coverUrl,
    number: row.unavailable ? null : row.number,
  }));
}

export default async function CollectionPage({ params }: Params) {
  const { id } = await params;
  const session = await getSession();
  if (!session) redirect(`/entrar?next=/biblioteca/colecciones/${id}`);

  // Solo el dueño la ve: una Colección ajena responde 404, igual que la API.
  const collection = await prisma.collection.findFirst({
    where: { id, userId: session.user.id },
    select: { id: true, name: true, shareId: true },
  });
  if (!collection) notFound();

  const rows = await loadRows(collection.id, session.user.id);

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader back={{ href: "/biblioteca", label: "Biblioteca" }} />
      <main
        id="contenido"
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 pt-8 pb-16 sm:px-6 sm:pt-10"
      >
        <CollectionEditor
          id={collection.id}
          name={collection.name}
          rows={rows}
          shareId={collection.shareId}
        />
      </main>
    </div>
  );
}
