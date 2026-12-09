"use client";

import { Button, Checkbox, Input, Label, Popover, TextField } from "@heroui/react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { MiniDeck } from "@/components/mini-deck";
import type { CollectionCard } from "@/lib/collections";

/**
 * Guardar la Serie en Colecciones desde su página (#45, #49). Un panel con una
 * casilla por Colección: marcar añade y desmarcar quita al instante, y el panel
 * sigue abierto. Crear una nueva y añadir es un solo gesto dentro del panel:
 * es un diálogo, no un Menu, así que el campo recibe el teclado.
 */
export function CollectionPicker({ seriesId, collections }: { seriesId: string; collections: CollectionCard[] }) {
  const router = useRouter();
  // Copia local: el panel no cierra, así que el refresh no basta para marcar al instante.
  const [rows, setRows] = useState(collections);
  // Colecciones con una petición en vuelo: su casilla queda en solo lectura
  // (marcar y desmarcar no se cruzan) y el refresh no la pisa a medias.
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  // El servidor manda tras cada refresh (mismo criterio que FollowButton), salvo con
  // peticiones en vuelo: depende solo de `collections`, no de `busy`.
  useEffect(() => {
    if (busy.size === 0) setRows(collections);
  }, [collections]);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Solo un fallo al crear marca el campo del nombre como inválido.
  const [nameInvalid, setNameInvalid] = useState(false);
  const [pending, startTransition] = useTransition();

  const failure = async (response: Response, fallback: string) => {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    setError(body?.error ?? fallback);
  };

  // Optimista y sin bloquear: marcar varias seguidas no espera a la anterior.
  // Si el servidor dice que no (tope de 100), la casilla vuelve y el motivo sale en el panel.
  const toggle = async (row: CollectionCard) => {
    setError(null);
    setNameInvalid(false);
    const set = (has: boolean, count: number) =>
      setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, has, count } : r)));
    const mark = (on: boolean) =>
      setBusy((prev) => {
        const next = new Set(prev);
        if (on) next.add(row.id);
        else next.delete(row.id);
        return next;
      });
    set(!row.has, row.count + (row.has ? -1 : 1));
    mark(true);
    const response = await fetch(`/api/collections/${row.id}/series/${seriesId}`, {
      method: row.has ? "DELETE" : "POST",
    }).finally(() => mark(false));
    if (!response.ok) {
      set(row.has, row.count);
      return failure(response, "No se pudo actualizar la Colección");
    }
    router.refresh();
  };

  const createAndAdd = () =>
    startTransition(async () => {
      setError(null);
      setNameInvalid(false);
      const created = await fetch("/api/collections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (!created.ok) {
        setNameInvalid(true);
        return failure(created, "No se pudo crear la Colección");
      }
      const collection = (await created.json()) as { id: string; name: string };
      const added = await fetch(`/api/collections/${collection.id}/series/${seriesId}`, { method: "POST" });
      if (!added.ok) return failure(added, "No se pudo añadir la Serie");
      setRows((prev) => [{ ...collection, count: 1, covers: [], has: true }, ...prev]);
      setName("");
      router.refresh();
    });

  const saved = rows.filter((row) => row.has).length;

  return (
    <Popover
      onOpenChange={(open) => {
        if (open) return;
        setError(null);
        setNameInvalid(false);
      }}
    >
      <Button
        data-testid="colecciones-serie"
        variant="secondary"
        size="lg"
        className="text-foreground [--button-bg:color-mix(in_oklab,var(--foreground)_16%,transparent)] [--button-bg-hover:color-mix(in_oklab,var(--foreground)_26%,transparent)] lg:w-auto lg:px-6"
      >
        <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" viewBox="0 0 24 24"><path d="M4 7h7l2 2h7v10H4z" /><path d="M4 7V5h6l2 2" /></svg>
        {saved === 0 ? "Colecciones" : saved === 1 ? "En 1 Colección" : `En ${saved} Colecciones`}
      </Button>
      <Popover.Content placement="bottom end" className="w-[min(22rem,calc(100vw-2rem))]">
        <Popover.Dialog className="flex flex-col gap-3">
          <Popover.Heading className="text-base font-semibold">Guardar en Colecciones</Popover.Heading>
          {rows.length === 0 ? (
            <p className="text-sm text-muted">Aún no tienes Colecciones. Crea la primera aquí abajo.</p>
          ) : (
            <ul className="-mx-2 flex max-h-72 flex-col overflow-y-auto">
              {rows.map((row) => (
                <li key={row.id}>
                  <Checkbox
                    aria-label={row.name}
                    isSelected={row.has}
                    isReadOnly={busy.has(row.id)}
                    onChange={() => toggle(row)}
                    className="w-full"
                  >
                    <Checkbox.Content className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-surface-secondary">
                      <MiniDeck covers={row.covers} compact className="w-8 shrink-0" />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-sm font-medium">{row.name}</span>
                        <span className="text-xs text-muted tabular-nums">
                          {row.count === 1 ? "1 Serie" : `${row.count} Series`}
                        </span>
                      </span>
                      <Checkbox.Control>
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                    </Checkbox.Content>
                  </Checkbox>
                </li>
              ))}
            </ul>
          )}
          <form
            className="flex items-end gap-2 border-t border-separator pt-3"
            onSubmit={(event) => {
              event.preventDefault();
              createAndAdd();
            }}
          >
            <TextField
              value={name}
              onChange={setName}
              isInvalid={nameInvalid}
              // Solo lectura, no deshabilitado, mientras crea: deshabilitar quita
              // el foco y el panel deja de oír Escape y Tab.
              isReadOnly={pending}
              className="flex-1"
            >
              <Label>Nueva Colección</Label>
              <Input data-testid="nombre-coleccion-menu" placeholder="isekai" />
            </TextField>
            <Button type="submit" isPending={pending} data-testid="crear-coleccion-menu">
              Crear y añadir
            </Button>
          </form>
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
