"use client";

import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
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
  SearchField,
  TextField,
  toast,
} from "@heroui/react";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import type { CollectionSeriesRow } from "@/lib/collections";
import { chapterNumber } from "@/lib/format";

type SearchResult = { id: string; slug: string; title: string; coverUrl: string | null };

// Curva de salida fuerte del sistema de movimiento de Colecciones (#49).
const EASE = "cubic-bezier(0.23, 1, 0.32, 1)";

/** Fila arrastrable: el asa lleva los sensores; el resto de la fila queda clicable. */
function SortableRow({ row, children }: { row: CollectionSeriesRow; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: row.id, transition: { duration: 200, easing: EASE } });
  return (
    <li
      ref={setNodeRef}
      // La fila levantada sube a la sombra de los flotantes y escala 1,02; al
      // soltar se asienta en 200 ms con la misma curva.
      style={{
        transform: CSS.Transform.toString(transform),
        transition: [transition, `scale 200ms ${EASE}`].filter(Boolean).join(", "),
      }}
      data-testid={row.unavailable ? `hueco-${row.id}` : `fila-${row.slug}`}
      className={`flex items-center gap-3 rounded-lg bg-surface p-2 ${isDragging ? "relative z-10 scale-[1.02] shadow-overlay" : ""}`}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={`Reordenar ${row.title ?? "Serie no disponible"}`}
        data-testid={`asa-${row.unavailable ? row.id : row.slug}`}
        className="shrink-0 cursor-grab touch-none rounded-md px-1 py-2 text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:cursor-grabbing"
      >
        <svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor" aria-hidden="true">
          <circle cx="3" cy="3" r="1.5" /><circle cx="9" cy="3" r="1.5" />
          <circle cx="3" cy="8" r="1.5" /><circle cx="9" cy="8" r="1.5" />
          <circle cx="3" cy="13" r="1.5" /><circle cx="9" cy="13" r="1.5" />
        </svg>
      </button>
      {children}
    </li>
  );
}

const thumb = "relative aspect-2/3 w-10 shrink-0 overflow-hidden rounded-md bg-surface-tertiary";

/**
 * Modo «Editar» de una Colección (#46, #47, #49): renombrar en el título,
 * añadir por buscador del Catálogo, quitar con Deshacer, reordenar por
 * arrastre y borrar con confirmación. Compartir vive en la barra del dueño.
 */
export function CollectionEditor({ id, name, rows }: { id: string; name: string; rows: CollectionSeriesRow[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [actionError, setActionError] = useState<string | null>(null);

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
        setDraft(name);
        return;
      }
      router.refresh();
    });
  };

  // Buscador del Catálogo: reutiliza GET /api/series?q= (search.md).
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const search = async (q: string) => {
    setQuery(q);
    if (!q.trim()) {
      setResults([]);
      return;
    }
    setSearching(true);
    try {
      const response = await fetch(`/api/series?q=${encodeURIComponent(q)}&limit=8`);
      if (response.ok) {
        const body = (await response.json()) as { items: SearchResult[] };
        setResults(body.items);
      }
    } finally {
      setSearching(false);
    }
  };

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

  const add = (seriesId: string) =>
    serial(async () => {
      setActionError(null);
      const response = await fetch(`/api/collections/${id}/series/${seriesId}`, { method: "POST" });
      if (!response.ok) {
        // Topes y demás motivos del servidor, donde ocurren.
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        setActionError(body?.error ?? "No se pudo añadir la Serie");
        return;
      }
      known.current = [...known.current, seriesId];
      router.refresh();
    });

  // Deshacer (#49): volver a añadir (queda al final) y reponer el orden con la
  // Serie en su puesto. El aviso sale como Toast: «Deshacer» puede pulsarse
  // después de «Listo», con el editor ya desmontado.
  const undo = (seriesId: string, index: number) =>
    serial(async () => {
      const added = await fetch(`/api/collections/${id}/series/${seriesId}`, { method: "POST" });
      if (!added.ok) {
        toast.danger("No se pudo deshacer: la Serie sigue quitada");
        return;
      }
      const ids = known.current.filter((rowId) => rowId !== seriesId);
      ids.splice(index, 0, seriesId);
      const ordered = await fetch(`/api/collections/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seriesIds: ids }),
      });
      if (ordered.ok) known.current = ids;
      else {
        known.current = [...known.current.filter((rowId) => rowId !== seriesId), seriesId];
        toast.danger("La Serie volvió, pero al final de la lista");
      }
      router.refresh();
    });

  const removeSeries = (row: CollectionSeriesRow, index: number) =>
    serial(async () => {
      setActionError(null);
      const response = await fetch(`/api/collections/${id}/series/${row.id}`, { method: "DELETE" });
      if (!response.ok) {
        setActionError("No se pudo quitar la Serie");
        return;
      }
      known.current = known.current.filter((rowId) => rowId !== row.id);
      router.refresh();
      const key = toast(`Quitada «${row.title ?? "Serie no disponible"}»`, {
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

  const inCollection = new Set(rows.map((row) => row.id));

  // Arrastre (#47): copia local del orden para mover la lista al instante.
  // El servidor manda tras cada refresh (mismo criterio que el nombre).
  const [order, setOrder] = useState(rows);
  useEffect(() => setOrder(rows), [rows]);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const reorder = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const previous = order;
    const from = previous.findIndex((row) => row.id === active.id);
    const to = previous.findIndex((row) => row.id === over.id);
    const next = arrayMove(previous, from, to);
    setOrder(next);
    serial(async () => {
      setActionError(null);
      // El mismo movimiento sobre la lista del servidor, no sobre la pintada.
      const [a, b] = [known.current.indexOf(String(active.id)), known.current.indexOf(String(over.id))];
      if (a < 0 || b < 0) return router.refresh(); // ya no está: manda lo que diga el servidor
      const ids = arrayMove(known.current, a, b);
      const response = await fetch(`/api/collections/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seriesIds: ids }),
      });
      if (response.ok) known.current = ids;
      else {
        // Optimista con aviso: si guardar falla, la lista vuelve a su sitio.
        setOrder(previous);
        setActionError("No se pudo guardar el orden");
        return;
      }
      router.refresh();
    });
  };

  // Borrar: confirmación con el recuento, como el menú de Capítulo (#41).
  const [confirming, setConfirming] = useState(false);
  const remove = () =>
    startTransition(async () => {
      const response = await fetch(`/api/collections/${id}`, { method: "DELETE" });
      if (!response.ok) {
        setActionError("No se pudo borrar la Colección");
        setConfirming(false);
        return;
      }
      router.push("/biblioteca");
    });

  const count = rows.filter((row) => !row.unavailable).length;
  const unavailable = rows.length - count;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-1">
        {/* El título visible es el campo del nombre; el lector de pantalla también necesita el h1. */}
        <h1 className="sr-only">Editar «{name}»</h1>
        <TextField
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
          <Input data-testid="nombre-coleccion-pagina" className="h-auto py-1.5 text-3xl font-semibold tracking-tight" />
          <FieldError>{nameError}</FieldError>
        </TextField>
        <p className="text-sm text-muted tabular-nums">
          {count === 1 ? "1 Serie" : `${count} Series`}
          {unavailable > 0 ? ` · +${unavailable} no disponible${unavailable === 1 ? "" : "s"}` : ""}
        </p>
      </div>

      <section aria-labelledby="buscar-title" className="flex flex-col gap-3">
        <h2 id="buscar-title" className="text-xl font-semibold tracking-tight">
          Añadir Series
        </h2>
        <SearchField
          fullWidth
          aria-label="Buscar en el Catálogo"
          value={query}
          onChange={search}
          onSubmit={search}
          onClear={() => search("")}
          // Colección vacía (recién creada o «Añadir Series»): lo siguiente es buscar.
          autoFocus={rows.length === 0}
        >
          <Label className="sr-only">Buscar en el Catálogo</Label>
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input data-testid="buscador-coleccion" placeholder="Buscar Series…" />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
        {searching ? <p className="text-sm text-muted">Buscando…</p> : null}
        {results.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {results.map((result) => (
              <li
                key={result.id}
                data-testid={`resultado-${result.slug}`}
                className="flex items-center gap-3 rounded-lg bg-surface p-2"
              >
                <span className={thumb}>
                  {result.coverUrl ? (
                    <img alt="" src={result.coverUrl} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="size-full object-cover" />
                  ) : null}
                </span>
                <span className="line-clamp-2 flex-1 text-sm font-medium">{result.title}</span>
                {inCollection.has(result.id) ? (
                  <span className="text-xs text-muted">Ya está</span>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    data-testid={`anadir-${result.slug}`}
                    isDisabled={pending}
                    onPress={() => add(result.id)}
                  >
                    Añadir
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section aria-labelledby="lista-title" className="flex flex-col gap-3">
        <h2 id="lista-title" className="text-xl font-semibold tracking-tight">
          Orden
        </h2>
        {order.length === 0 ? (
          <p className="text-sm text-muted">Añade Series para empezar.</p>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={reorder}>
            <SortableContext items={order.map((row) => row.id)} strategy={verticalListSortingStrategy}>
              <ul className="flex flex-col gap-2">
                {order.map((row, index) => (
                  <SortableRow key={row.id} row={row}>
                    <span className={thumb}>
                      {row.coverUrl ? (
                        <img alt="" src={row.coverUrl} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="size-full object-cover" />
                      ) : null}
                    </span>
                    {row.unavailable ? (
                      <span className="flex-1 text-sm text-muted">Serie no disponible</span>
                    ) : (
                      <NextLink
                        href={`/series/${row.slug}`}
                        className="flex-1 text-sm font-medium hover:underline hover:underline-offset-2"
                      >
                        {row.title}
                        {row.number !== null ? (
                          <span className="block text-xs text-muted tabular-nums">
                            Capítulo {chapterNumber.format(row.number)}
                          </span>
                        ) : null}
                      </NextLink>
                    )}
                    <Button
                      size="sm"
                      variant="tertiary"
                      data-testid={`quitar-${row.unavailable ? row.id : row.slug}`}
                      isDisabled={pending}
                      onPress={() => removeSeries(row, index)}
                    >
                      Quitar
                    </Button>
                  </SortableRow>
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        )}
      </section>

      {actionError ? (
        <p role="alert" className="text-sm text-danger">
          {actionError}
        </p>
      ) : null}

      <div className="border-t border-separator pt-6">
        <Button variant="danger-soft" data-testid="borrar-coleccion" onPress={() => setConfirming(true)}>
          Borrar Colección
        </Button>
      </div>

      <AlertDialog.Backdrop isOpen={confirming} onOpenChange={setConfirming}>
        <AlertDialog.Container>
          <AlertDialog.Dialog className="sm:max-w-[400px]">
            <AlertDialog.Header>
              <AlertDialog.Heading>¿Borrar «{name}»?</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p>
                Se quitan sus {rows.length === 1 ? "1 Serie" : `${rows.length} Series`} de la lista; las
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
    </div>
  );
}
