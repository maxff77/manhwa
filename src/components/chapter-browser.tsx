"use client";

import { Button, ScrollShadow, SearchField, ToggleButton, ToggleButtonGroup } from "@heroui/react";
import NextLink from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";

import { ChapterMenu } from "@/components/chapter-menu";
import { ChapterItem, ChapterPick, ChapterState, SelectButton } from "@/components/chapter-selection";
import { chapterNumber } from "@/lib/format";
import { tramosOf } from "@/lib/tramos";

export type ChapterTile = {
  id: string;
  externalId: string;
  number: number;
  /** Fecha ya formateada en el servidor: aquí saldría en la zona del navegador y rompería la hidratación. */
  date: { iso: string; text: string } | null;
  isNew: boolean;
  read: boolean;
  /** Anteriores aún no Leídos. */
  unreadBefore: number;
};

/**
 * Los Capítulos de una Serie por tramos. El orden y el tramo viven en la URL
 * (`?orden=antiguos&tramo=2`): al volver del lector con «atrás» se cae en el
 * mismo sitio. Escribir un número busca en todos los tramos a la vez.
 */
export function ChapterBrowser({
  slug,
  chapters,
  currentId,
  signedIn,
}: {
  slug: string;
  chapters: ChapterTile[];
  /** Capítulo por el que va el Usuario: se marca y decide el tramo que se abre. */
  currentId: string | null;
  signedIn: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [query, setQuery] = useState("");
  const scroller = useRef<HTMLDivElement>(null);

  const oldestFirst = params.get("orden") === "antiguos";
  const tramos = tramosOf(chapters);
  const own = tramos.findIndex((tramo) => tramo.chapters.some((c) => c.id === currentId));
  const fallback = own >= 0 ? own : oldestFirst ? tramos.length - 1 : 0;
  const asked = Number(params.get("tramo") ?? NaN) - 1;
  const index = tramos[asked] ? asked : fallback;

  /** Sin pasar por el servidor: cambiar de tramo o de orden es instantáneo. */
  function setParam(name: string, value: string | null) {
    const next = new URLSearchParams(params);
    if (value === null) next.delete(name);
    else next.set(name, value);
    const search = next.size > 0 ? `?${next}` : "";
    window.history.replaceState(null, "", pathname + search + window.location.hash);
  }

  const typed = query.trim().replace(".", ",");
  const found = typed ? chapters.filter((c) => chapterNumber.format(c.number).startsWith(typed)) : null;
  const shown = [...(found ?? tramos[index].chapters)].sort((a, b) =>
    oldestFirst ? a.number - b.number : b.number - a.number,
  );
  const href = (chapter: ChapterTile) => `/series/${slug}/capitulo/${chapter.externalId}`;

  // Con muchos tramos, el abierto puede quedar fuera de la fila en el móvil.
  useLayoutEffect(() => {
    const row = scroller.current;
    const pill = row?.querySelector<HTMLElement>('[data-selected="true"]');
    if (row && pill) row.scrollLeft = pill.offsetLeft - (row.clientWidth - pill.offsetWidth) / 2;
  }, []);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {tramos.length > 1 ? (
          <>
            <ScrollShadow
              ref={scroller}
              orientation="horizontal"
              hideScrollBar
              className="order-last -mx-4 w-[calc(100%+2rem)] px-4 py-1 sm:-mx-1 sm:px-1 lg:order-none lg:w-auto lg:min-w-0 lg:flex-1"
            >
              <ToggleButtonGroup
                isDetached
                aria-label="Tramos de Capítulos"
                size="sm"
                selectionMode="single"
                disallowEmptySelection={!found}
                selectedKeys={found ? [] : [String(index)]}
                onSelectionChange={(keys) => {
                  const [key] = keys;
                  if (key === undefined) return;
                  setQuery("");
                  setParam("tramo", String(Number(key) + 1));
                }}
                className="gap-1.5"
              >
                {tramos.map((tramo, i) => (
                  <ToggleButton key={tramo.label} id={String(i)} className="serie-pick tabular-nums after:absolute after:inset-x-0 after:-inset-y-1 after:content-['']">
                    {tramo.label}
                  </ToggleButton>
                ))}
              </ToggleButtonGroup>
            </ScrollShadow>
            <SearchField
              aria-label="Ir al Capítulo número"
              value={query}
              onChange={setQuery}
              onSubmit={() => {
                const exact = found?.find((c) => chapterNumber.format(c.number) === typed) ?? (found?.length === 1 ? found[0] : null);
                if (exact) router.push(href(exact));
              }}
              className="min-w-28 flex-1 lg:w-36 lg:flex-none"
            >
              <SearchField.Group className="rounded-3xl">
                <SearchField.SearchIcon />
                {/* 16 px en el móvil: con menos, iOS amplía la página al enfocar. */}
                <SearchField.Input inputMode="decimal" placeholder="Ir al n.º" className="w-full min-w-0 text-base tabular-nums sm:text-sm" />
                <SearchField.ClearButton className="relative after:absolute after:-inset-3 after:content-['']" />
              </SearchField.Group>
            </SearchField>
          </>
        ) : null}
        {chapters.length > 1 ? (
          <Button
            size="sm"
            variant="secondary"
            className="relative after:absolute after:inset-x-0 after:-inset-y-1 after:content-['']"
            aria-label={`Orden: ${oldestFirst ? "Antiguos" : "Recientes"} primero`}
            onPress={() => setParam("orden", oldestFirst ? null : "antiguos")}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
              <path d={oldestFirst ? "M7 20V5M3 9l4-4 4 4M14 7h3M14 12h5M14 17h7" : "M7 4v15M3 15l4 4 4-4M14 7h7M14 12h5M14 17h3"} />
            </svg>
            {/* A 360 px no caben campo, orden y Seleccionar: queda el icono, con su nombre accesible. */}
            <span className="max-[24rem]:hidden">{oldestFirst ? "Antiguos" : "Recientes"}</span>
          </Button>
        ) : null}
        {/* Descargar exige sesión: sin ella no se ofrece Seleccionar. */}
        {signedIn ? <SelectButton /> : null}
      </div>

      <p aria-live="polite" className={found?.length === 0 ? "py-6 text-sm text-muted" : "sr-only"}>
        {found === null
          ? ""
          : found.length === 0
            ? `No hay ningún Capítulo ${typed}. El último es el ${chapterNumber.format(tramos[0].chapters[0].number)}.`
            : found.length === 1
              ? "1 Capítulo"
              : `${found.length} Capítulos`}
      </p>

      {shown.length > 0 ? (
        <ol
          aria-label="Capítulos"
          className={`grid gap-2 lg:grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] ${
            // Con sesión cada casilla lleva su menú «⋮» y necesita más ancho.
            signedIn ? "grid-cols-[repeat(auto-fill,minmax(4.75rem,1fr))]" : "grid-cols-[repeat(auto-fill,minmax(4rem,1fr))]"
          }`}
        >
          {shown.map((chapter) => (
            <Tile
              key={chapter.id}
              slug={slug}
              href={href(chapter)}
              chapter={chapter}
              current={chapter.id === currentId}
              signedIn={signedIn}
            />
          ))}
        </ol>
      ) : null}
    </div>
  );
}

function Tile({
  slug,
  href,
  chapter,
  current,
  signedIn,
}: {
  slug: string;
  href: string;
  chapter: ChapterTile;
  current: boolean;
  signedIn: boolean;
}) {
  const { read, isNew, date } = chapter;
  const number = chapterNumber.format(chapter.number);
  // Una palabra manda sobre la fecha, que queda para lectores de pantalla.
  const word = read ? "Leído" : current ? "Vas aquí" : isNew ? "Nuevo" : null;
  return (
    // El color vive en el <li>: la casilla y su menú «⋮» lo comparten.
    <ChapterItem
      number={chapter.number}
      className={`serie-tile group relative ${isNew ? "text-accent-foreground" : read ? "text-muted" : "text-foreground"}`}
    >
      <NextLink
        href={href}
        data-testid={`capitulo-${chapter.externalId}`}
        className={`flex h-15 flex-col justify-between rounded-xl px-2.5 py-2.5 tabular-nums outline-none transition-[background-color,scale] duration-160 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] focus-visible:status-focused motion-reduce:transition-none lg:h-16 lg:px-3 ${
          isNew ? "bg-accent hover:bg-accent-hover" : read ? "bg-surface/50 hover:bg-surface-secondary" : "bg-surface hover:bg-surface-secondary"
        } ${current ? "shadow-[inset_0_0_0_2px_var(--accent)]" : ""}`}
      >
        {/* Con menú, los números largos («192,1», «180,15») bajan de tamaño para no pisar el «⋮». */}
        <span className={`${signedIn && number.length > 3 ? (number.length > 5 ? "text-sm" : "text-base") : "text-lg"} leading-none font-semibold tracking-tight`}>
          <span className="sr-only">Capítulo </span>
          {number}
        </span>
        {/* El estado de la Descarga ocupa esta línea; el texto sigue para lectores de pantalla. */}
        <span className={`truncate text-xs leading-none group-has-[.tile-state]:opacity-0 ${word && !read ? "font-semibold" : "text-muted"}`}>
          {read ? (
            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" className="mr-1 inline size-3 align-[-0.0625rem]">
              <path d="M3 8.5 6.5 12 13 4.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : null}
          {word}
          {date ? (
            <time dateTime={date.iso} className={word ? "sr-only" : undefined}>
              {word ? ", " : null}
              {date.text}
            </time>
          ) : word ? null : (
            <>
              <span aria-hidden="true">—</span>
              <span className="sr-only">, sin fecha</span>
            </>
          )}
        </span>
      </NextLink>
      {signedIn ? (
        <>
          <ChapterState id={chapter.id} externalId={chapter.externalId} />
          <ChapterPick id={chapter.id} number={chapter.number} label={`Capítulo ${number}`} />
          <ChapterMenu
            slug={slug}
            externalId={chapter.externalId}
            label={`Capítulo ${number}`}
            read={read}
            unreadBefore={chapter.unreadBefore}
          />
        </>
      ) : null}
    </ChapterItem>
  );
}
