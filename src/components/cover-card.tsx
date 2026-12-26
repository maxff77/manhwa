import NextLink from "next/link";

import { FadeImg } from "@/components/deck-rail";
import { STATUS_LABEL } from "@/lib/format";

const EASE = "ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none";

/**
 * Tarjeta de una Serie: la usan el Catálogo, «Continúa leyendo» y la
 * Biblioteca. La portada va entera, sin nada encima ni caja alrededor, y
 * proyecta una sombra con sus propios colores; el texto queda sobre la página.
 * 7:12 es la proporción de 9 de cada 10 portadas de Olympus: a 2:3 se cortaba el
 * título dibujado en ellas.
 * `children` es la barra de avance: se ve pegada a la portada, pero en el DOM va
 * al final para que el nombre del enlace diga antes la Serie y el Capítulo.
 */
export function CoverCard({
  testId,
  href,
  title,
  coverUrl,
  status,
  chapter,
  detail,
  eager,
  reason,
  children,
}: {
  testId: string;
  href: string;
  title: string;
  coverUrl: string | null;
  status: string;
  chapter: string;
  detail?: React.ReactNode;
  eager: boolean;
  /** Por qué se recomienda (#90). */
  reason?: string;
  children?: React.ReactNode;
}) {
  const loading = eager ? "eager" : "lazy";
  return (
    <NextLink
      data-testid={testId}
      href={href}
      className={`group isolate flex flex-col gap-3.5 text-foreground no-underline outline-none transition-[scale] duration-160 active:scale-[0.98] ${EASE}`}
    >
      <span
        className={`relative isolate -z-10 block aspect-7/12 rounded-2xl bg-surface-tertiary transition-[translate] duration-200 group-focus-visible:status-focused after:absolute after:inset-0 after:rounded-2xl after:ring-1 after:ring-foreground/10 after:ring-inset pointer-fine:group-hover:-translate-y-1 motion-reduce:translate-none ${EASE}`}
      >
        {coverUrl ? (
          <>
            {/* La sombra es la propia portada desenfocada: cada Serie proyecta su color. */}
            <FadeImg
              src={coverUrl}
              loading={loading}
              className="absolute inset-x-[6%] -bottom-2.5 -z-10 h-1/2 w-[88%] object-cover object-bottom opacity-45 blur-lg saturate-150 pointer-fine:group-hover:opacity-80"
            />
            <FadeImg src={coverUrl} loading={loading} className="absolute inset-0 size-full rounded-2xl object-cover" />
          </>
        ) : (
          <span
            aria-hidden="true"
            className="grid size-full place-items-center text-5xl font-semibold text-muted"
          >
            {title.replace(/^[^\p{L}\p{N}]+/u, "").charAt(0) || "?"}
          </span>
        )}
      </span>
      <span className="order-last flex flex-col gap-1">
        <span className="line-clamp-2 text-sm leading-snug font-semibold text-pretty break-words">{title}</span>
        <span className="flex flex-wrap gap-x-1.5 text-[0.8125rem] leading-snug tabular-nums">
          <span className="font-medium">{chapter}</span>
          {detail ? <span className="text-muted">{detail}</span> : null}
        </span>
        <span className="text-xs text-muted">Cómic · {STATUS_LABEL[status] ?? status}</span>
        {reason ? <span className="line-clamp-2 text-xs text-muted">{reason}</span> : null}
      </span>
      {children}
    </NextLink>
  );
}
