"use client";

import { AlertDialog, Button, FieldError, Input, Label, SearchField, TextField } from "@heroui/react";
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

/**
 * Gestión de una Colección (#46): renombrar inline, añadir por buscador del
 * Catálogo, quitar y borrar con confirmación. El orden por arrastre es #47.
 */
export function CollectionEditor({
  id,
  name,
  rows,
}: {
  id: string;
  name: string;
  rows: CollectionSeriesRow[];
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
        {rows.length === 0 ? (
          <p className="text-sm text-muted">Añade Series para empezar.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {rows.map((row) => (
              <li
                key={row.id}
                data-testid={row.unavailable ? `hueco-${row.id}` : `fila-${row.slug}`}
                className="flex items-center gap-3 rounded-lg bg-surface p-2"
              >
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
              </li>
            ))}
          </ul>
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
