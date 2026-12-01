import { Chip } from "@heroui/react";
import NextLink from "next/link";

/**
 * Tarjeta de portada de una Serie: la usan el Catálogo, «Continúa leyendo» y la
 * Biblioteca. El color lo pone la portada; sin ella, la inicial del título.
 */
export function CoverCard({
  testId,
  href,
  title,
  coverUrl,
  chapter,
  eager,
  children,
}: {
  testId: string;
  href: string;
  title: string;
  coverUrl: string | null;
  chapter: string | null;
  eager: boolean;
  children: React.ReactNode;
}) {
  return (
    <NextLink
      data-testid={testId}
      href={href}
      className="group flex flex-col gap-2 rounded-lg text-foreground no-underline outline-none focus-visible:status-focused"
    >
      <div className="relative aspect-2/3 overflow-hidden rounded-lg bg-surface-tertiary">
        {coverUrl ? (
          <img
            alt=""
            src={coverUrl}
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
            {title.replace(/^[^\p{L}\p{N}]+/u, "").charAt(0) || "?"}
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
      {/* Dos líneas reservadas: la línea de estado queda alineada en todo el carril. */}
      <span className="line-clamp-2 min-h-[2lh] text-sm leading-snug font-medium group-hover:underline group-hover:underline-offset-2">
        {title}
      </span>
      {children}
    </NextLink>
  );
}
