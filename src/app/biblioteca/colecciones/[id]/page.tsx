import { buttonVariants } from "@heroui/styles";
import type { Metadata } from "next";
import NextLink from "next/link";
import { notFound, redirect } from "next/navigation";

import { CollectionEditor } from "@/components/collection-editor";
import { CollectionShare } from "@/components/collection-share";
import { CollectionShowcase } from "@/components/collection-showcase";
import { SiteHeader } from "@/components/site-header";
import { loadCollectionRows } from "@/lib/collections";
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

/**
 * Página del dueño (#46, #49): la misma vitrina que recibe el enlace, con los
 * huecos y la barra del dueño. «Editar» es un modo que vive en la URL
 * (`?editar`) para que recargar no saque de él.
 */
export default async function CollectionPage({
  params,
  searchParams,
}: Params & { searchParams: Promise<{ editar?: string }> }) {
  const { id } = await params;
  const editing = (await searchParams).editar !== undefined;
  const session = await getSession();
  if (!session) redirect(`/entrar?next=/biblioteca/colecciones/${id}`);

  // Solo el dueño la ve: una Colección ajena responde 404, igual que la API.
  const collection = await prisma.collection.findFirst({
    where: { id, userId: session.user.id },
    select: { id: true, name: true, shareId: true },
  });
  if (!collection) notFound();

  const rows = await loadCollectionRows(collection.id, session.user.id);
  const base = `/biblioteca/colecciones/${collection.id}`;

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader back={{ href: "/biblioteca", label: "Biblioteca" }} />
      <main id="contenido" className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 pt-6 pb-16 sm:pt-8">
        {/* Barra del dueño. Entrar y salir de «Editar» reemplaza la entrada del historial. */}
        <div className="flex justify-end gap-2 px-4 sm:px-6">
          {editing ? (
            <NextLink href={base} replace className={buttonVariants()}>
              Listo
            </NextLink>
          ) : (
            <>
              <CollectionShare id={collection.id} name={collection.name} shareId={collection.shareId} />
              <NextLink href={`${base}?editar`} replace className={buttonVariants({ variant: "secondary" })}>
                Editar
              </NextLink>
            </>
          )}
        </div>
        {editing ? (
          <div className="mx-auto w-full max-w-3xl px-4 motion-safe:animate-[edit-in_200ms_cubic-bezier(0.23,1,0.32,1)_both] motion-reduce:animate-[fade-in_200ms_ease-out_both] sm:px-6">
            <CollectionEditor id={collection.id} name={collection.name} rows={rows} />
          </div>
        ) : (
          <CollectionShowcase
            name={collection.name}
            rows={rows}
            empty={
              <div className="flex flex-col items-start gap-3 rounded-2xl border border-dashed border-border p-6">
                <p className="text-sm text-muted">Aún no hay Series en esta Colección.</p>
                <NextLink href={`${base}?editar`} replace className={buttonVariants()}>
                  Añadir Series
                </NextLink>
              </div>
            }
          />
        )}
      </main>
    </div>
  );
}
