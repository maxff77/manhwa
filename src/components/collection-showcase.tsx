import NextLink from "next/link";

import { DeckRail, FadeImg } from "@/components/deck-rail";
import type { CollectionSeriesRow } from "@/lib/collections";
import { chapterNumber } from "@/lib/format";

const initial = (title: string) => title.replace(/^[^\p{L}\p{N}]+/u, "").charAt(0) || "?";
const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Vitrina de una Colección (#49): un mazo con una Serie por pantalla y una tira
 * de miniaturas como índice. La comparten la vista pública y la página del
 * dueño; no sabe quién mira. Los huecos solo llegan si la página los manda.
 * Las tarjetas se pintan en el servidor; la isla cliente es `DeckRail`.
 */
export function CollectionShowcase({
  name,
  rows,
  empty,
}: {
  name: string;
  rows: CollectionSeriesRow[];
  /** Lo que ocupa el sitio del mazo cuando la Colección no tiene Series. */
  empty: React.ReactNode;
}) {
  const count = rows.filter((row) => !row.unavailable).length;
  const gaps = rows.length - count;

  const heading = (
    <div className="flex min-w-0 flex-col gap-0.5">
      <p className="text-[0.8125rem] text-muted">Colección</p>
      <h1 className="text-3xl leading-tight font-semibold tracking-tight text-balance break-words">{name}</h1>
      {rows.length > 0 ? (
        <p className="mt-1 text-sm text-muted tabular-nums">
          {count === 1 ? "1 Serie" : `${count} Series`}
          {gaps > 0 ? ` · +${gaps} no disponible${gaps === 1 ? "" : "s"}` : count > 1 ? " · en este orden" : ""}
        </p>
      ) : null}
    </div>
  );

  if (rows.length === 0) {
    return (
      <div className="flex flex-col gap-5">
        <div className="px-4 sm:px-6">{heading}</div>
        <div className="px-4 sm:px-6">{empty}</div>
      </div>
    );
  }

  return (
    <DeckRail heading={heading} thumbs={rows.map(({ title, coverUrl }) => ({ title, coverUrl }))}>
      {rows.map((row, index) => (
        <li
          key={row.id}
          id={`serie-${index + 1}`}
          data-pieza={index}
          data-testid={row.unavailable ? `tarjeta-hueco-${row.id}` : `tarjeta-${row.slug}`}
          className="flex w-[min(18rem,calc(100vw-6.5rem))] shrink-0 snap-start"
        >
          <DeckCard row={row} index={index} size={rows.length} />
        </li>
      ))}
    </DeckRail>
  );
}

/** Tarjeta del mazo: la portada casi a ancho completo, pintada por detrás con ella misma. */
function DeckCard({ row, index, size }: { row: CollectionSeriesRow; index: number; size: number }) {
  const position = `${pad(index + 1)} / ${pad(size)}`;
  // content-visibility: las tarjetas lejos de la pantalla no pintan su desenfoque.
  const frame =
    "relative isolate flex w-full flex-col gap-3 overflow-hidden rounded-2xl p-3.5 [contain-intrinsic-size:auto_34rem] [content-visibility:auto]";
  const eager = index < 2;

  if (row.unavailable) {
    // El hueco solo lo ve el dueño (#46): neutro, sin enlace, en su posición.
    return (
      <div className={`${frame} bg-surface-secondary`}>
        <p className="text-[0.8125rem] font-semibold text-muted tabular-nums">{position}</p>
        <div className="grid aspect-2/3 place-items-center rounded-lg border border-dashed border-border text-sm text-muted">
          Serie no disponible
        </div>
        <p className="min-h-[3lh] text-[1.375rem] leading-tight font-semibold text-muted">Serie no disponible</p>
      </div>
    );
  }

  const title = row.title ?? "";
  const chapter = row.number === null ? null : `Capítulo ${chapterNumber.format(row.number)}`;
  return (
    <NextLink
      href={`/series/${row.slug}`}
      aria-label={`${index + 1} de ${size}: ${title}${chapter ? `, ${chapter}` : ""}`}
      className={`${frame} dark bg-surface text-foreground outline-none transition-transform duration-160 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:status-focused active:scale-[0.98] motion-reduce:transition-none`}
    >
      {row.coverUrl ? (
        <FadeImg
          src={row.coverUrl}
          loading={eager ? "eager" : "lazy"}
          className="absolute inset-0 -z-20 size-full scale-125 object-cover blur-2xl saturate-150"
        />
      ) : null}
      {/* El velo garantiza el contraste AA del texto blanco sobre cualquier portada. */}
      <span
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-linear-to-b from-background/65 via-background/75 to-background/90"
      />
      <span aria-hidden="true" className="flex justify-between text-[0.8125rem] font-semibold text-foreground/90 tabular-nums">
        <span>{position}</span>
        {index === 0 && size > 1 ? <span className="hidden pointer-coarse:inline">Desliza →</span> : null}
      </span>
      <span className="relative aspect-2/3 overflow-hidden rounded-lg bg-surface-tertiary shadow-[0_10px_28px_rgb(0_0_0/0.45)]">
        {row.coverUrl ? (
          <FadeImg src={row.coverUrl} loading={eager ? "eager" : "lazy"} className="size-full object-cover" />
        ) : (
          <span aria-hidden="true" className="grid size-full place-items-center text-6xl font-semibold text-muted">
            {initial(title)}
          </span>
        )}
        {chapter ? (
          <span className="absolute bottom-2 left-2 flex h-6 items-center rounded-md bg-background px-2 text-xs font-medium tabular-nums">
            {chapter}
          </span>
        ) : null}
      </span>
      <span className="line-clamp-3 min-h-[3lh] text-[1.375rem] leading-tight font-semibold tracking-tight break-words">
        {title}
      </span>
      <span aria-hidden="true" className="mt-auto text-sm text-foreground/90 underline underline-offset-3">
        Ver Serie
      </span>
    </NextLink>
  );
}
