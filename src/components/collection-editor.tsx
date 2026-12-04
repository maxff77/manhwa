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
  InputGroup,
  Label,
  SearchField,
  Switch,
  TextField,
} from "@heroui/react";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

export type CollectionSeriesRow = {
  id: string;
  slug: string | null;
  title: string | null;
  coverUrl: string | null;
  number: number | null;
  unavailable: boolean;
};

type SearchResult = { id: string; slug: string; title: string; coverUrl: string | null };

/** Fila arrastrable: el asa lleva los sensores; el resto de la fila queda clicable. */
function SortableRow({ row, children }: { row: CollectionSeriesRow; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: row.id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      data-testid={row.unavailable ? `hueco-${row.id}` : `fila-${row.slug}`}
      className={`flex items-center gap-3 rounded-lg bg-surface p-2 ${isDragging ? "relative z-10 opacity-80 shadow-lg" : ""}`}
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

/**
 * Gestión de una Colección (#46, #47): renombrar inline, añadir por buscador
 * del Catálogo, quitar, borrar con confirmación y reordenar por arrastre.
 */
export function CollectionEditor({
  id,
  name,
  rows,
  shareId,
}: {
  id: string;
  name: string;
  rows: CollectionSeriesRow[];
  shareId: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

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

  const [actionError, setActionError] = useState<string | null>(null);
  const mutate = (url: string, method: "POST" | "DELETE") =>
    startTransition(async () => {
      setActionError(null);
      const response = await fetch(url, { method });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        setActionError(body?.error ?? "No se pudo actualizar la Colección");
        return;
      }
      router.refresh();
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
    startTransition(async () => {
      setActionError(null);
      const response = await fetch(`/api/collections/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seriesIds: next.map((row) => row.id) }),
      });
      if (!response.ok) {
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

  // Compartir (#48): el servidor manda el shareId tras cada refresh. Copia local
  // para que el interruptor y la URL respondan al instante.
  const [share, setShare] = useState(shareId);
  useEffect(() => setShare(shareId), [shareId]);
  const [copied, setCopied] = useState(false);
  // El origen solo existe en el navegador: leerlo durante el render rompe el
  // SSR de una Colección ya compartida. Se fija al montar; hasta entonces el
  // campo muestra la ruta relativa.
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const toggleShare = (next: boolean) =>
    startTransition(async () => {
      setActionError(null);
      const response = await fetch(`/api/collections/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shared: next }),
      });
      if (!response.ok) {
        setActionError("No se pudo actualizar el enlace");
        return;
      }
      const body = (await response.json()) as { shareId: string | null };
      setShare(body.shareId);
      setCopied(false);
      router.refresh();
    });
  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // El navegador niega el portapapeles sin foco o sin permiso: el enlace
      // sigue en un campo de solo lectura, así que se puede copiar a mano.
      setActionError("No se pudo copiar; selecciona el enlace y cópialo a mano");
    }
  };

  const count = rows.filter((row) => !row.unavailable).length;
  const unavailable = rows.length - count;
  // La URL completa se arma con el origen del navegador; en el servidor solo
  // existe la ruta, así que el SSR no lee `window`.
  const shareUrl = share ? `${origin}/compartida/${share}` : null;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <TextField
          className="max-w-sm flex-1"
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
          <Label className="sr-only">Nombre de la Colección</Label>
          <Input data-testid="nombre-coleccion-pagina" className="text-2xl font-semibold" />
          <FieldError>{nameError}</FieldError>
        </TextField>
        <Button variant="danger-soft" data-testid="borrar-coleccion" onPress={() => setConfirming(true)}>
          Borrar
        </Button>
      </div>

      <p className="text-sm text-muted tabular-nums">
        {count === 1 ? "1 Serie" : `${count} Series`}
        {unavailable > 0 ? ` · +${unavailable} no disponible${unavailable === 1 ? "" : "s"}` : ""}
      </p>

      <section aria-labelledby="compartir-title" className="flex flex-col gap-3">
        <h2 id="compartir-title" className="sr-only">
          Compartir
        </h2>
        <Switch
          data-testid="interruptor-compartir"
          isSelected={Boolean(share)}
          isDisabled={pending}
          onChange={toggleShare}
        >
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            Compartir con enlace
          </Switch.Content>
        </Switch>
        {shareUrl ? (
          <TextField fullWidth value={shareUrl} isReadOnly>
            <Label className="sr-only">Enlace público de la Colección</Label>
            <InputGroup fullWidth>
              <InputGroup.Input data-testid="enlace-compartido" />
              <InputGroup.Suffix className="pe-0">
                <Button
                  size="sm"
                  variant="ghost"
                  data-testid="copiar-enlace"
                  onPress={() => copyLink(shareUrl)}
                >
                  {copied ? "Copiado" : "Copiar"}
                </Button>
              </InputGroup.Suffix>
            </InputGroup>
          </TextField>
        ) : null}
      </section>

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
                <span className="relative aspect-2/3 w-10 shrink-0 overflow-hidden rounded-md bg-surface-tertiary">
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
                    onPress={() => mutate(`/api/collections/${id}/series/${result.id}`, "POST")}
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
          Series
        </h2>
        {order.length === 0 ? (
          <p className="text-sm text-muted">Añade Series para empezar.</p>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={reorder}>
            <SortableContext items={order.map((row) => row.id)} strategy={verticalListSortingStrategy}>
              <ul className="flex flex-col gap-2">
                {order.map((row) => (
                  <SortableRow key={row.id} row={row}>
                    <span className="relative aspect-2/3 w-10 shrink-0 overflow-hidden rounded-md bg-surface-tertiary">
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
                          <span className="block text-xs text-muted tabular-nums">Capítulo {row.number}</span>
                        ) : null}
                      </NextLink>
                    )}
                    <Button
                      size="sm"
                      variant="tertiary"
                      data-testid={`quitar-${row.unavailable ? row.id : row.slug}`}
                      isDisabled={pending}
                      onPress={() => mutate(`/api/collections/${id}/series/${row.id}`, "DELETE")}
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
