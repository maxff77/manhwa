import { buttonVariants } from "@heroui/styles";
import NextLink from "next/link";

import { ThemeToggle } from "@/components/theme-toggle";
import { getSession } from "@/lib/session";

/**
 * Barra de la app fuera del lector. La raíz (el Catálogo) muestra la marca; las
 * pantallas de debajo muestran «‹ Destino» para subir un nivel, como en el móvil.
 */
export async function SiteHeader({
  back,
  account = true,
  wide = false,
}: {
  back?: { href: string; label: string };
  /** Las pantallas de cuenta lo apagan: un «Entrar» estando en Entrar no lleva a ningún sitio. */
  account?: boolean;
  /** A sangre en escritorio, alineada con el margen del panel de portadas de las pantallas de cuenta. */
  wide?: boolean;
}) {
  const session = account ? await getSession() : null;
  return (
    <>
      <a
        href="#contenido"
        className="sr-only rounded-md px-3 py-2 text-sm font-medium focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-50 focus:bg-surface focus:text-foreground focus:shadow-overlay"
      >
        Saltar al contenido
      </a>

      <header className="border-b border-separator">
        <div
          className={`mx-auto flex h-16 w-full items-center justify-between gap-4 px-4 sm:px-6 ${wide ? "lg:px-10 xl:px-14" : "max-w-6xl"}`}
        >
          {back ? (
            <NextLink
              href={back.href}
              // -ml-3: la flecha queda alineada con el borde del contenido, no el fondo del botón.
              className={buttonVariants({ variant: "ghost", size: "lg", className: "-ml-3 gap-1 px-3" })}
            >
              <svg
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.75"
                viewBox="0 0 24 24"
              >
                <path d="m15 18-6-6 6-6" />
              </svg>
              {back.label}
            </NextLink>
          ) : (
            <NextLink
              href="/"
              className="rounded-sm text-lg font-semibold tracking-tight text-foreground outline-none focus-visible:status-focused"
            >
              Suki
            </NextLink>
          )}
          <div className="flex min-w-0 items-center gap-1">
            {/* La Biblioteca es un destino real desde #30: la barra ya puede nombrarla.
                Si «‹ Biblioteca» ya sube a ella, repetirla solo empuja la barra fuera de 390 px. */}
            {back?.href === "/biblioteca" ? null : (
              <NextLink
                href="/biblioteca"
                className={buttonVariants({ variant: "ghost", size: "lg", className: "px-3" })}
              >
                Biblioteca
              </NextLink>
            )}
            {session ? (
              <NextLink
                href="/ajustes"
                className={buttonVariants({ variant: "ghost", size: "lg", className: "min-w-0 px-3 text-sm text-muted" })}
              >
                <span className="truncate">@{session.user.username ?? session.user.name}</span>
              </NextLink>
            ) : !account ? null : (
              <NextLink
                href="/entrar"
                className={buttonVariants({ variant: "ghost", size: "lg", className: "px-3" })}
              >
                Entrar
              </NextLink>
            )}
            <ThemeToggle />
          </div>
        </div>
      </header>
    </>
  );
}
