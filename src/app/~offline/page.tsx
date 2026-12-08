import { Card } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import type { Metadata } from "next";
import NextLink from "next/link";

import { SiteHeader } from "@/components/site-header";

// Prerenderizada a propósito: el service worker la precachea y la sirve cuando
// una navegación no cacheada falla sin conexión (#32, offline-pwa.md).
export const dynamic = "force-static";

export const metadata: Metadata = { title: "Sin conexión" };

export default function OfflinePage() {
  return (
    <div className="flex min-h-dvh flex-col">
      {/* El shell de DESIGN.md también aquí: esta página se sirve como documento
          y el Usuario aterriza en ella directamente. Sin sesión que leer: la
          barra no pide cuenta (una navegación sin red no puede resolverla). */}
      <SiteHeader back={{ href: "/", label: "Catálogo" }} account={false} />
      <main
        id="contenido"
        className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 pt-8 pb-16 sm:px-6 sm:pt-10"
      >
        <h1 className="text-3xl font-semibold tracking-tight">Sin conexión</h1>
        <Card className="max-w-xl">
          <Card.Header>
            <h2 className="text-sm leading-6 font-medium text-foreground">
              Esta pantalla necesita red
            </h2>
            <Card.Description>
              Tu Biblioteca sigue disponible sin conexión.
            </Card.Description>
          </Card.Header>
          <Card.Footer>
            {/* ponytail: la sección Descargas no existe hasta #34, así que el
                acceso lleva a la Biblioteca, donde vivirá. Un ancla a una
                sección inexistente es un enlace roto hoy. Al llegar #34:
                href="/biblioteca#descargas" y volver a nombrarlo «Descargas». */}
            <NextLink href="/biblioteca" className={buttonVariants({ size: "lg" })}>
              Descargas
            </NextLink>
            <NextLink
              href="/biblioteca"
              className={buttonVariants({ variant: "ghost", size: "lg" })}
            >
              Biblioteca
            </NextLink>
          </Card.Footer>
        </Card>
      </main>
    </div>
  );
}
