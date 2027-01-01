import NextLink from "next/link";

import { NotificationBell } from "@/components/notification-bell";
import { SukiMark } from "@/components/suki-mark";
import { ThemeToggle } from "@/components/theme-toggle";
import { getSession } from "@/lib/session";

/**
 * Barra de la app fuera del lector. El inicio y el Catálogo muestran la marca; las
 * pantallas de debajo muestran «‹ Destino» para subir un nivel, como en el móvil.
 */
export async function SiteHeader({
  back,
  current,
  account = true,
  wide = false,
}: {
  back?: { href: string; label: string };
  /** Sección en la que se está; la barra la marca. */
  current?: "inicio" | "catalogo" | "biblioteca";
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

      <header className="nh-bar">
        <div className={`nh-inner ${wide ? "nh-wide" : "max-w-6xl"}`}>
          {back ? (
            <NextLink href={back.href} className="nh-back" aria-label={back.label}>
              <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" viewBox="0 0 24 24">
                <path d="m15 18-6-6 6-6" />
              </svg>
              <span className="nh-back-label">{back.label}</span>
            </NextLink>
          ) : (
            <NextLink href="/" className="nh-brand">
              <SukiMark className="h-4.5 w-auto" />
              <span className="nh-wordmark">Suki</span>
            </NextLink>
          )}
          <nav className="nh-center" aria-label="Navegación principal">
            <NextLink
              href="/"
              className="nh-pill"
              aria-label="Inicio"
              data-active={current === "inicio"}
              aria-current={current === "inicio" ? "page" : undefined}
            >
              <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" viewBox="0 0 24 24">
                <path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1Z" />
              </svg>
              <span className="nh-pill-label">Inicio</span>
            </NextLink>
            <NextLink
              href="/catalogo"
              className="nh-pill"
              aria-label="Catálogo"
              data-active={current === "catalogo"}
              aria-current={current === "catalogo" ? "page" : undefined}
            >
              <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" viewBox="0 0 24 24">
                <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
                <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
                <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
                <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
              </svg>
              <span className="nh-pill-label">Catálogo</span>
            </NextLink>
            {back?.href === "/biblioteca" ? null : (
              <NextLink
                href="/biblioteca"
                className="nh-pill"
                aria-label="Biblioteca"
                data-active={current === "biblioteca"}
                aria-current={current === "biblioteca" ? "page" : undefined}
              >
                <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" viewBox="0 0 24 24">
                  <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H9v16H5.5A1.5 1.5 0 0 1 4 18.5Z" />
                  <path d="M9 4h4.5A1.5 1.5 0 0 1 15 5.5v13a1.5 1.5 0 0 1-1.5 1.5H9" />
                  <path d="m17.4 5.6 2.2 12.6" />
                </svg>
                <span className="nh-pill-label" data-keep-mobile>Biblioteca</span>
              </NextLink>
            )}
          </nav>
          <div className="nh-right">
            {session ? <NotificationBell /> : null}
            {session ? (
              <NextLink href="/ajustes" className="nh-icon-link" aria-label={`Ajustes de ${session.user.username ?? session.user.name}`}>
                <span className="nh-initial" aria-hidden="true">{(session.user.username ?? session.user.name ?? "?").slice(0, 1)}</span>
              </NextLink>
            ) : !account ? null : (
              <NextLink href="/entrar" className="nh-icon-link" aria-label="Entrar">
                <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" viewBox="0 0 24 24">
                  <path d="M15 3h3.5A1.5 1.5 0 0 1 20 4.5v15a1.5 1.5 0 0 1-1.5 1.5H15" />
                  <path d="M10 8l4 4-4 4M14 12H4" />
                </svg>
              </NextLink>
            )}
            {/* Con sesión el tema se cambia en Ajustes: aquí no cabe junto a la campana y la inicial. */}
            {session ? null : <ThemeToggle />}
          </div>
        </div>
      </header>
    </>
  );
}
