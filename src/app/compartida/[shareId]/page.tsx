import { buttonVariants } from "@heroui/styles";
import type { Metadata } from "next";
import NextLink from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";

import { CollectionShowcase } from "@/components/collection-showcase";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { loadCollectionRows } from "@/lib/collections";
import { prisma } from "@/lib/db";
import { coverAbsoluteUrl } from "@/lib/image-url";
import { getSession } from "@/lib/session";

// Por petición, sin caché (#48): el Progreso del dueño cambia mientras lee y
// una respuesta con datos de un Usuario no debe quedar en caché compartida.
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ shareId: string }> };

/**
 * La Colección detrás de un enlace activo con sus Series visibles. Desactivada
 * o inexistente → null. `cache`: los metadatos y la página leen una sola vez por petición.
 */
const loadShared = cache(async (shareId: string) => {
  const collection = await prisma.collection.findUnique({
    where: { shareId },
    select: { id: true, name: true, userId: true },
  });
  if (!collection) return null;
  // Los huecos de Series retiradas no se ofrecen en público (#48).
  const rows = (await loadCollectionRows(collection.id, collection.userId)).filter((row) => !row.unavailable);
  return { name: collection.name, rows };
});

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const shared = await loadShared((await params).shareId);
  if (!shared) return {};
  // La vista previa nombra la Colección, nunca al dueño. La imagen es la portada
  // de la primera Serie visible, servida por nuestro proxy (#61) con URL absoluta.
  // No se genera ninguna imagen propia.
  const description = `${shared.rows.length === 1 ? "1 Serie" : `${shared.rows.length} Series`} en Suki`;
  // Si la primera no tiene portada, no hay imagen: no se busca la de otra.
  const first = shared.rows[0];
  const cover = first?.slug && first.coverUrl ? coverAbsoluteUrl(first.slug) : null;
  return {
    title: shared.name,
    description,
    openGraph: { title: shared.name, description, images: cover ? [cover] : undefined },
  };
}

/** Vista pública de una Colección compartida: la vitrina sin edición, sin sesión (#48, #49). */
export default async function SharedCollectionPage({ params }: Params) {
  const shared = await loadShared((await params).shareId);
  if (!shared) notFound();
  const session = await getSession();

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main id="contenido" className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-12 pt-6 pb-16 sm:pt-10">
        <CollectionShowcase
          name={shared.name}
          rows={shared.rows}
          empty={<p className="text-sm text-muted">Esta Colección aún no tiene Series.</p>}
        />
        {/* Invitación discreta: es la única página que ve quien aún no usa Suki. */}
        <aside
          aria-label="Colecciones en Suki"
          className="mx-4 flex flex-col items-start gap-3 border-t border-separator pt-6 sm:mx-6"
        >
          {session ? (
            <>
              <p className="text-sm text-muted">Agrupa tus Series en tus propias listas.</p>
              <NextLink href="/biblioteca" className={buttonVariants({ variant: "secondary" })}>
                Crear una Colección
              </NextLink>
            </>
          ) : (
            <>
              <div className="flex flex-col gap-1">
                <p className="text-base font-semibold">Crea tus propias Colecciones en Suki</p>
                <p className="text-sm text-muted">Agrupa Series en listas con nombre y compártelas con un enlace.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <NextLink href="/registro" className={buttonVariants({ variant: "secondary" })}>
                  Crear cuenta
                </NextLink>
                <NextLink href="/catalogo" className={buttonVariants({ variant: "ghost" })}>
                  Explorar el Catálogo
                </NextLink>
              </div>
            </>
          )}
        </aside>
      </main>
      <SiteFooter />
    </div>
  );
}
