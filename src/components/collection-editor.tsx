"use client";

import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  AlertDialog,
  Button,
  FieldError,
  Input,
  Label,
  ScrollShadow,
  SearchField,
  Spinner,
  TextField,
  toast,
} from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { FadeImg } from "@/components/deck-rail";
import type { CollectionSeriesRow } from "@/lib/collections";
import { chapterNumber } from "@/lib/format";

type SearchResult = { id: string; slug: string; title: string; coverUrl: string | null };
type Search = { query: string; items: SearchResult[]; failed: boolean };
type Saved = "idle" | "saved" | "error";

// Curva de salida fuerte del sistema de movimiento de Colecciones (#49).
const EASE = "cubic-bezier(0.23, 1, 0.32, 1)";
const pad = (n: number) => String(n).padStart(2, "0");
const initial = (title: string) => title.replace(/^[^\p{L}\p{N}]+/u, "").charAt(0) || "?";
const nameOf = (row: CollectionSeriesRow | undefined) => row?.title ?? "Serie no disponible";

const icon = { "aria-hidden": true, fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round", strokeWidth: 2, viewBox: "0 0 24 24" } as const;
const CheckIcon = ({ className = "size-4" }: { className?: string }) => (
  <svg {...icon} className={className}><path d="M20 6 9 17l-5-5" /></svg>
);
const PlusIcon = () => (
  <svg {...icon} className="size-4"><path d="M12 5v14M5 12h14" /></svg>
);
const CloseIcon = () => (
  <svg {...icon} className="size-4"><path d="M18 6 6 18M6 6l12 12" /></svg>
);
const AlertIcon = () => (
  <svg {...icon} className="size-4"><circle cx="12" cy="12" r="9" /><path d="M12 8v4M12 16h.01" /></svg>
);
const GripIcon = ({ className = "" }: { className?: string }) => (
  <svg width="10" height="14" viewBox="0 0 12 16" fill="currentColor" aria-hidden="true" className={className}>
    <circle cx="3" cy="3" r="1.5" /><circle cx="9" cy="3" r="1.5" />
    <circle cx="3" cy="8" r="1.5" /><circle cx="9" cy="8" r="1.5" />
    <circle cx="3" cy="13" r="1.5" /><circle cx="9" cy="13" r="1.5" />
  </svg>
);

/** Miniatura 2:3 de las filas y los resultados. Sin portada, la inicial; un hueco, contorno discontinuo. */
function Thumb({ title, coverUrl, gap = false }: { title: string | null; coverUrl: string | null; gap?: boolean }) {
  return (
    <span
      className={`relative grid aspect-2/3 w-10 shrink-0 place-items-center overflow-hidden rounded-md ${gap ? "border border-dashed border-border" : "bg-surface-tertiary"}`}
    >
      {coverUrl ? (
        <FadeImg src={coverUrl} loading="lazy" className="absolute inset-0 size-full object-cover" />
      ) : title ? (
        <span aria-hidden="true" className="text-sm font-semibold text-muted">
          {initial(title)}
        </span>
      ) : null}
    </span>
  );
}

/**
 * Fila arrastrable. El asa lleva los sensores; el resto queda clicable. Al
 * quitarla se pliega (rejilla 1fr → 0fr) y queda inerte hasta que el refresh
 * la desmonta; una recién añadida se despliega desde 0fr.
 */
function SortableRow({
  row,
  position,
  divider,
  leaving,
  entering,
  onRemove,
}: {
  row: CollectionSeriesRow;
  position: number;
  divider: boolean;
  leaving: boolean;
  entering: boolean;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: row.id, disabled: leaving, transition: { duration: 200, easing: EASE } });
  const name = nameOf(row);
  const key = row.unavailable ? row.id : row.slug;
  return (
    <li
      ref={setNodeRef}
      inert={leaving}
      // La fila levantada sube a la sombra de los flotantes y escala 1,02; al
      // soltar se asienta en 200 ms con la misma curva. Plegar y desplegar usan
      // la misma curva: el estilo en línea manda sobre cualquier clase.
      style={{
        transform: CSS.Transform.toString(transform),
        transition: [transition, `scale 200ms ${EASE}`, `grid-template-rows 200ms ${EASE}`, `opacity 160ms ${EASE}`]
          .filter(Boolean)
          .join(", "),
      }}
      data-testid={leaving ? undefined : row.unavailable ? `hueco-${row.id}` : `fila-${row.slug}`}
      className={`edit-row grid ${leaving ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]"} ${entering ? "starting:grid-rows-[0fr] starting:opacity-0" : ""} ${isDragging ? "relative z-10 scale-[1.02] rounded-lg bg-surface shadow-overlay" : ""}`}
    >
      <div className="min-h-0 overflow-hidden">
        <div
          className={`flex items-center gap-2 py-2 ps-1 pe-2 sm:gap-3 sm:pe-3 ${divider && !isDragging ? "border-t border-separator" : "border-t border-transparent"}`}
        >
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`Reordenar ${name}`}
            data-testid={`asa-${key}`}
            className="grid h-11 w-8 shrink-0 cursor-grab touch-none place-items-center rounded-md text-muted transition-colors duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:cursor-grabbing"
          >
            <GripIcon />
          </button>
          <span aria-hidden="true" className="w-5 shrink-0 text-xs text-muted tabular-nums">
            {pad(position)}
          </span>
          <Thumb title={row.title} coverUrl={row.coverUrl} gap={row.unavailable} />
          {row.unavailable ? (
            <span className="min-w-0 flex-1 text-sm">
              <span className="block text-muted">Serie no disponible</span>
              <span className="block text-xs text-muted">Ya no está en el Catálogo</span>
            </span>
          ) : (
            <NextLink
              href={`/series/${row.slug}`}
              className="min-w-0 flex-1 rounded-sm text-sm font-medium text-foreground outline-none hover:underline hover:underline-offset-2 focus-visible:status-focused"
            >
              <span className="line-clamp-2">{row.title}</span>
              {row.number !== null ? (
                <span className="block text-xs font-normal text-muted tabular-nums">
                  Capítulo {chapterNumber.format(row.number)}
                </span>
              ) : null}
            </NextLink>
          )}
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label={`Quitar ${name}`}
            data-testid={`quitar-${key}`}
            className="shrink-0 text-muted data-[hovered=true]:text-foreground"
            onPress={onRemove}
          >
            <CloseIcon />
          </Button>
        </div>
      </div>
    </li>
  );
}

/** Estado del guardado en la barra: cada cambio se guarda solo, así que se dice. */
function SaveStatus({ state }: { state: "saving" | Saved }) {
  const label = {
    idle: "Los cambios se guardan solos",
    saving: "Guardando…",
    saved: "Guardado",
    error: "No se guardó el último cambio",
  }[state];
  // Fundido cruzado con 2 px de desenfoque, como «Copiar» → «Copiado».
  const swap = (on: boolean) =>
    `col-start-1 row-start-1 flex items-center gap-1.5 transition-[opacity,filter] duration-200 ease-out motion-reduce:transition-none ${on ? "" : "pointer-events-none opacity-0 blur-[2px]"}`;
  return (
    <>
      <p role="status" className="sr-only">
        {state === "idle" ? "" : label}
      </p>
      <div aria-hidden="true" className="grid min-w-0 text-sm text-muted">
        <span className={swap(state === "idle")}>
          <span className="truncate">Los cambios se guardan solos</span>
        </span>
        <span className={swap(state === "saving")}>
          <Spinner size="sm" color="current" className="size-3.5" />
          Guardando…
        </span>
        <span className={swap(state === "saved")}>
          <CheckIcon className="size-3.5" />
          Guardado
        </span>
        <span className={`${swap(state === "error")} text-danger`}>
          <AlertIcon />
          <span className="truncate">No se guardó el último cambio</span>
        </span>
      </div>
    </>
  );
}

/**
 * Modo «Editar» de una Colección (#46, #47, #49): barra fija con «Listo» y el
 * estado del guardado, el nombre como título editable, buscador del Catálogo
 * para añadir, lista numerada para reordenar y quitar con Deshacer, y borrar
 * con confirmación. En escritorio el buscador queda fijo a la derecha de la lista.
 */
export function CollectionEditor({
  id,
  name,
  rows,
  doneHref,
}: {
  id: string;
  name: string;
  rows: CollectionSeriesRow[];
  doneHref: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [saved, setSaved] = useState<Saved>("idle");
  const fail = (message: string) => {
    setSaved("error");
    toast.danger(message);
  };

  // Renombrar: guarda al salir del campo o con Enter; Escape revierte.
  const [draft, setDraft] = useState(name);
  // El servidor manda tras cada refresh (mismo criterio que FollowButton).
  useEffect(() => setDraft(name), [name]);
  const [nameError, setNameError] = useState<string | null>(null);
  const saveName = () => {
    if (draft === name) return;
    startTransition(async () => {
      setNameError(null);
      const response = await fetch(`/api/collections/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: draft }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        setNameError(body?.error ?? "No se pudo renombrar la Colección");
        setSaved("error");
        setDraft(name);
        return;
      }
      setSaved("saved");
      router.refresh();
    });
  };

  // Buscador del Catálogo: reutiliza GET /api/series?q= (search.md). Espera a
  // que se deje de teclear y cancela la petición anterior: una respuesta
  // lenta nunca pisa a la de una búsqueda más nueva.
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<Search | null>(null);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setSearch(null);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const response = await fetch(`/api/series?q=${encodeURIComponent(q)}&limit=8`, { signal: controller.signal });
        if (!response.ok) throw new Error(String(response.status));
        const body = (await response.json()) as { items: SearchResult[] };
        setSearch({ query: q, items: body.items, failed: false });
      } catch {
        if (!controller.signal.aborted) setSearch({ query: q, items: [], failed: true });
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  // El PATCH de orden reemplaza la lista entera: una lista vieja borraría las
  // Series que falten. Por eso añadir, quitar, deshacer y arrastrar van de una
  // en una, y `known` lleva la lista que tiene el servidor tras cada una. Se
  // relee de `rows` solo en reposo: `pending` dura hasta que llega el refresh.
  const known = useRef(rows.map((row) => row.id));
  useEffect(() => {
    if (!pending) known.current = rows.map((row) => row.id);
  }, [rows, pending]);
  const queue = useRef(Promise.resolve());
  const serial = (task: () => Promise<void>) => {
    queue.current = queue.current.then(
      () => new Promise<void>((done) => startTransition(() => task().finally(done))),
    );
  };

  // Lo que se pinta va por delante del servidor: una fila quitada se pliega al
  // instante (`leaving`) y una añadida aparece al final (`adding`). Ninguno toca
  // `known`: la cola sigue construyendo el orden desde la lista del servidor.
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const [adding, setAdding] = useState<ReadonlyMap<string, CollectionSeriesRow>>(new Map());
  const without = <T,>(set: ReadonlySet<T>, item: T) => new Set([...set].filter((value) => value !== item));
  useEffect(() => {
    const ids = new Set(rows.map((row) => row.id));
    // Una quitada se olvida cuando el servidor ya no la trae; una añadida, cuando ya la trae.
    setLeaving((previous) => new Set([...previous].filter((rowId) => ids.has(rowId))));
    setAdding((previous) => new Map([...previous].filter(([rowId]) => !ids.has(rowId))));
  }, [rows]);

  // Arrastre (#47): copia local del orden para mover la lista al instante.
  // El servidor manda tras cada refresh (mismo criterio que el nombre).
  const [order, setOrder] = useState(rows);
  useEffect(() => setOrder(rows), [rows]);
  const ordered = new Set(order.map((row) => row.id));
  const display = [...order, ...[...adding.values()].filter((row) => !ordered.has(row.id))];
  const visible = display.filter((row) => !leaving.has(row.id));
  const inCollection = new Set(visible.map((row) => row.id));

  const searchInput = useRef<HTMLInputElement>(null);
  const resultsList = useRef<HTMLUListElement>(null);
  const add = (result: SearchResult, target: EventTarget) => {
    if (inCollection.has(result.id)) return;
    // El botón deja paso a «Añadida»: el foco salta al siguiente «Añadir», o
    // vuelve al buscador, en vez de perderse en el documento.
    if (document.activeElement === target) {
      const buttons = [...(resultsList.current?.querySelectorAll<HTMLElement>("[data-anadir]") ?? [])];
      const at = buttons.indexOf(target as HTMLElement);
      (buttons[at + 1] ?? buttons[at - 1] ?? searchInput.current)?.focus();
    }
    setLeaving((previous) => without(previous, result.id));
    setAdding((previous) =>
      new Map(previous).set(result.id, { ...result, number: null, unavailable: false }),
    );
    serial(async () => {
      const response = await fetch(`/api/collections/${id}/series/${result.id}`, { method: "POST" });
      if (!response.ok) {
        // Topes y demás motivos del servidor, donde ocurren.
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        setAdding((previous) => new Map([...previous].filter(([rowId]) => rowId !== result.id)));
        fail(body?.error ?? "No se pudo añadir la Serie");
        return;
      }
      known.current = [...known.current, result.id];
      setSaved("saved");
      router.refresh();
    });
  };

  // Deshacer (#49): volver a añadir (queda al final) y reponer el orden con la
  // Serie en su puesto. El aviso sale como Toast: «Deshacer» puede pulsarse
  // después de «Listo», con el editor ya desmontado.
  const undo = (seriesId: string, index: number) => {
    setLeaving((previous) => without(previous, seriesId));
    serial(async () => {
      const added = await fetch(`/api/collections/${id}/series/${seriesId}`, { method: "POST" });
      if (!added.ok) {
        setSaved("error");
        toast.danger("No se pudo deshacer: la Serie sigue quitada");
        return;
      }
      const ids = known.current.filter((rowId) => rowId !== seriesId);
      ids.splice(index, 0, seriesId);
      const response = await fetch(`/api/collections/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seriesIds: ids }),
      });
      if (response.ok) known.current = ids;
      else {
        known.current = [...known.current.filter((rowId) => rowId !== seriesId), seriesId];
        toast.danger("La Serie volvió, pero al final de la lista");
      }
      setSaved("saved");
      router.refresh();
    });
  };

  const removeSeries = (row: CollectionSeriesRow) => {
    setLeaving((previous) => new Set(previous).add(row.id));
    serial(async () => {
      // El puesto que tenía en el servidor, para que Deshacer la devuelva ahí.
      const index = Math.max(0, known.current.indexOf(row.id));
      const response = await fetch(`/api/collections/${id}/series/${row.id}`, { method: "DELETE" });
      if (!response.ok) {
        setLeaving((previous) => without(previous, row.id));
        fail("No se pudo quitar la Serie");
        return;
      }
      known.current = known.current.filter((rowId) => rowId !== row.id);
      setSaved("saved");
      router.refresh();
      const key = toast(`Quitada «${nameOf(row)}»`, {
        timeout: 5000,
        actionProps: {
          children: "Deshacer",
          variant: "secondary",
          onPress: () => {
            toast.close(key);
            undo(row.id, index);
          },
        },
      });
    });
  };

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const reorder = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const previous = display;
    const from = previous.findIndex((row) => row.id === active.id);
    const to = previous.findIndex((row) => row.id === over.id);
    setOrder(arrayMove(previous, from, to));
    serial(async () => {
      // El mismo movimiento sobre la lista del servidor, no sobre la pintada.
      const [a, b] = [known.current.indexOf(String(active.id)), known.current.indexOf(String(over.id))];
      if (a < 0 || b < 0) return router.refresh(); // ya no está: manda lo que diga el servidor
      const ids = arrayMove(known.current, a, b);
      const response = await fetch(`/api/collections/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seriesIds: ids }),
      });
      if (!response.ok) {
        // Optimista con aviso: si guardar falla, la lista vuelve a su sitio.
        setOrder(previous);
        fail("No se pudo guardar el orden");
        return;
      }
      known.current = ids;
      setSaved("saved");
      router.refresh();
    });
  };

  // El lector de pantalla oye el arrastre en español y con el título, no con el id.
  const titleOf = (rowId: UniqueIdentifier) => `«${nameOf(display.find((row) => row.id === rowId))}»`;
  const placeOf = (rowId: UniqueIdentifier) =>
    `puesto ${visible.findIndex((row) => row.id === rowId) + 1} de ${visible.length}`;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Cogida ${titleOf(active.id)}, en el ${placeOf(active.id)}.`,
    onDragOver: ({ active, over }) =>
      over ? `${titleOf(active.id)} pasa al ${placeOf(over.id)}.` : `${titleOf(active.id)} está fuera de la lista.`,
    onDragEnd: ({ active, over }) =>
      over ? `${titleOf(active.id)} soltada en el ${placeOf(over.id)}.` : `${titleOf(active.id)} soltada.`,
    onDragCancel: ({ active }) => `Movimiento cancelado: ${titleOf(active.id)} vuelve a su puesto.`,
  };
  const screenReaderInstructions = {
    draggable:
      "Para mover una Serie, pulsa Espacio o Intro. Cámbiala de puesto con las flechas arriba y abajo, y suéltala con Espacio o Intro. Escape cancela.",
  };

  // Borrar: confirmación con el recuento, como el menú de Capítulo (#41).
  const [confirming, setConfirming] = useState(false);
  const remove = () =>
    startTransition(async () => {
      const response = await fetch(`/api/collections/${id}`, { method: "DELETE" });
      if (!response.ok) {
        setConfirming(false);
        fail("No se pudo borrar la Colección");
        return;
      }
      router.push("/biblioteca");
    });

  const count = visible.filter((row) => !row.unavailable).length;
  const unavailable = visible.length - count;
  const firstVisible = display.findIndex((row) => !leaving.has(row.id));
  let position = 0;

  const q = query.trim();
  const shown = search && q ? search : null;
  const live = !q || !shown || searching ? "" : shown.failed ? "" : shown.items.length === 0 ? "Sin resultados" : `${shown.items.length} resultado${shown.items.length === 1 ? "" : "s"}`;

  return (
    <>
      {/* Barra del modo: «Listo» cae donde estaba «Editar». El relleno de arriba
          se va con el scroll (top negativo) y la barra se queda pegada. */}
      <div className="edit-bar sticky -top-3 z-20 bg-background pt-6 pb-3 sm:-top-5 sm:pt-8">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <SaveStatus state={pending ? "saving" : saved} />
          <NextLink href={doneHref} replace className={buttonVariants({ className: "shrink-0" })}>
            Listo
          </NextLink>
        </div>
      </div>

      <div className="mx-auto grid w-full max-w-6xl gap-x-12 gap-y-8 px-4 pt-1 motion-safe:animate-[edit-in_200ms_cubic-bezier(0.23,1,0.32,1)_both] motion-reduce:animate-[fade-in_200ms_ease-out_both] sm:px-6 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex min-w-0 flex-col gap-0.5 lg:col-start-1 lg:row-start-1">
          {/* El título visible es el campo del nombre; el lector de pantalla también necesita el h1. */}
          <h1 className="sr-only">Editar «{name}»</h1>
          <TextField
            fullWidth
            value={draft}
            onChange={setDraft}
            isInvalid={Boolean(nameError)}
            onBlur={saveName}
            onKeyDown={(event) => {
              if (event.key === "Enter") saveName();
              if (event.key === "Escape") {
                setDraft(name);
                setNameError(null);
              }
            }}
          >
            <Label className="text-[0.8125rem] font-normal text-muted">Nombre de la Colección</Label>
            {/* Se lee como el título de la vitrina, en el mismo sitio; el subrayado
                discontinuo dice que se puede escribir encima y mide lo que el nombre. */}
            <Input
              data-testid="nombre-coleccion-pagina"
              maxLength={60}
              autoComplete="off"
              spellCheck={false}
              className="-mx-2 h-auto w-[calc(100%+1rem)] min-w-[8ch] self-start rounded-lg supports-[field-sizing:content]:max-w-[calc(100%+1rem)] supports-[field-sizing:content]:w-auto supports-[field-sizing:content]:field-sizing-content border-x-0 border-t-0 border-b border-dashed border-border bg-transparent px-2 py-0.5 text-3xl leading-tight font-semibold tracking-tight shadow-none hover:bg-default focus:border-transparent focus:bg-field"
            />
            <FieldError>{nameError}</FieldError>
          </TextField>
          <p className="mt-1 text-sm text-muted tabular-nums">
            {count === 1 ? "1 Serie" : `${count} Series`}
            {unavailable > 0 ? ` · +${unavailable} no disponible${unavailable === 1 ? "" : "s"}` : ""}
          </p>
        </div>

        <section
          aria-labelledby="buscar-title"
          className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-20 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start"
        >
          <h2 id="buscar-title" className="text-lg font-semibold tracking-tight">
            Añadir Series
          </h2>
          <SearchField
            fullWidth
            aria-label="Buscar en el Catálogo"
            value={query}
            onChange={setQuery}
            // Colección vacía (recién creada o «Añadir Series»): lo siguiente es buscar.
            autoFocus={rows.length === 0}
          >
            <Label className="sr-only">Buscar en el Catálogo</Label>
            <SearchField.Group>
              {searching ? (
                <SearchField.SearchIcon>
                  <Spinner size="sm" color="current" />
                </SearchField.SearchIcon>
              ) : (
                <SearchField.SearchIcon />
              )}
              <SearchField.Input ref={searchInput} data-testid="buscador-coleccion" placeholder="Buscar por título…" />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          <p role="status" className="sr-only">
            {live}
          </p>
          {!q ? (
            <p className="text-sm text-muted">Escribe un título y añádelo desde aquí; entra al final de la lista.</p>
          ) : shown?.failed ? (
            <p className="text-sm text-danger">No se pudo buscar. Comprueba la conexión y vuelve a probar.</p>
          ) : shown && shown.items.length === 0 ? (
            searching ? null : (
              <p className="text-sm text-muted">Ningún título del Catálogo coincide con «{shown.query}».</p>
            )
          ) : shown ? (
            <ScrollShadow
              size={24}
              className={`rounded-xl bg-surface shadow-surface transition-opacity duration-150 lg:max-h-[calc(100dvh-13rem)] ${searching ? "opacity-60" : ""}`}
            >
              <ul ref={resultsList} aria-label={`Resultados para «${shown.query}»`}>
                {shown.items.map((result) => (
                  <li
                    key={result.id}
                    data-testid={`resultado-${result.slug}`}
                    className="flex items-center gap-3 border-t border-separator py-2 ps-2 pe-3 first:border-t-0"
                  >
                    <Thumb title={result.title} coverUrl={result.coverUrl} />
                    <span className="line-clamp-2 min-w-0 flex-1 text-sm font-medium">{result.title}</span>
                    {inCollection.has(result.id) ? (
                      <span className="flex shrink-0 items-center gap-1 px-2 text-xs text-muted transition-[opacity,scale] duration-200 ease-out starting:scale-95 starting:opacity-0">
                        <CheckIcon className="size-3.5" />
                        Añadida
                      </span>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        data-anadir=""
                        data-testid={`anadir-${result.slug}`}
                        aria-label={`Añadir ${result.title}`}
                        className="shrink-0"
                        onPress={(event) => add(result, event.target)}
                      >
                        <PlusIcon />
                        Añadir
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </ScrollShadow>
          ) : null}
        </section>

        <section aria-labelledby="lista-title" className="flex min-w-0 flex-col gap-3 lg:col-start-1 lg:row-start-2">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="lista-title" className="text-lg font-semibold tracking-tight">
              Orden
            </h2>
            {visible.length > 1 ? (
              <p className="flex items-center gap-1.5 text-xs text-muted">
                Arrastra desde <GripIcon className="h-3 w-2.5" /> para cambiarlo
              </p>
            ) : null}
          </div>
          {visible.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-sm text-muted">
              Añade Series para empezar.{" "}
              <span className="lg:hidden">Búscalas arriba por su título.</span>
              <span className="hidden lg:inline">Búscalas por su título en el panel de la derecha.</span>
            </p>
          ) : null}
          {display.length > 0 ? (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              accessibility={{ announcements, screenReaderInstructions }}
              onDragEnd={reorder}
            >
              <SortableContext items={display.map((row) => row.id)} strategy={verticalListSortingStrategy}>
                <ul className={`flex flex-col rounded-xl bg-surface shadow-surface ${visible.length === 0 ? "hidden" : ""}`}>
                  {display.map((row, index) => {
                    const isLeaving = leaving.has(row.id);
                    if (!isLeaving) position += 1;
                    return (
                      <SortableRow
                        key={row.id}
                        row={row}
                        position={position}
                        divider={index > firstVisible}
                        leaving={isLeaving}
                        entering={adding.has(row.id)}
                        onRemove={() => removeSeries(row)}
                      />
                    );
                  })}
                </ul>
              </SortableContext>
            </DndContext>
          ) : null}

          <div className="mt-8 flex flex-col items-start gap-3 border-t border-separator pt-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-0.5">
              <p className="text-sm font-medium">Borrar la Colección</p>
              <p className="text-sm text-muted">Desaparece la lista; sus Series siguen en el Catálogo.</p>
            </div>
            <Button variant="danger-soft" data-testid="borrar-coleccion" className="shrink-0" onPress={() => setConfirming(true)}>
              Borrar Colección
            </Button>
          </div>
        </section>
      </div>

      <AlertDialog.Backdrop isOpen={confirming} onOpenChange={setConfirming}>
        <AlertDialog.Container>
          <AlertDialog.Dialog className="sm:max-w-[400px]">
            <AlertDialog.Header>
              <AlertDialog.Heading>¿Borrar «{name}»?</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p>
                Se quitan sus {visible.length === 1 ? "1 Serie" : `${visible.length} Series`} de la lista; las
                Series siguen en el Catálogo.
              </p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button slot="close" variant="tertiary">
                Cancelar
              </Button>
              <Button variant="danger" isPending={pending} data-testid="confirmar-borrar" onPress={remove}>
                Borrar
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </>
  );
}
