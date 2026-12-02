"use client";

import { Button, Dropdown, FieldError, Input, Label, Modal, TextField } from "@heroui/react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

export type PickerCollection = { id: string; name: string; has: boolean };

/**
 * Añadir la Serie a Colecciones desde su página (#45). Pulsar una Colección la
 * añade o la quita y el menú sigue abierto para añadir a otra. «Crear nueva…»
 * crea y añade en un solo gesto. Solo añade: Seguir es su propio botón.
 */
export function CollectionPicker({
  seriesId,
  collections,
}: {
  seriesId: string;
  collections: PickerCollection[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Copia local del estado del servidor: el menú no cierra, así que el refresh
  // no basta para marcar la fila al instante.
  const [rows, setRows] = useState(collections);
  // El servidor manda tras cada refresh (mismo criterio que FollowButton).
  useEffect(() => setRows(collections), [collections]);
  const [pending, startTransition] = useTransition();

  const toggle = (row: PickerCollection) =>
    startTransition(async () => {
      setError(null);
      const response = await fetch(`/api/collections/${row.id}/series/${seriesId}`, {
        method: row.has ? "DELETE" : "POST",
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? "No se pudo actualizar la Colección");
        return;
      }
      setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, has: !r.has } : r)));
      router.refresh();
    });

  const createAndAdd = () =>
    startTransition(async () => {
      setError(null);
      const created = await fetch("/api/collections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (!created.ok) {
        const body = (await created.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? "No se pudo crear la Colección");
        return;
      }
      const collection = (await created.json()) as { id: string; name: string };
      const added = await fetch(`/api/collections/${collection.id}/series/${seriesId}`, {
        method: "POST",
      });
      if (!added.ok) {
        const body = (await added.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? "No se pudo añadir la Serie");
        return;
      }
      setRows((prev) => [{ ...collection, has: true }, ...prev]);
      setCreating(false);
      setName("");
      router.refresh();
    });

  return (
    <>
    <Dropdown
      isOpen={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next && !creating) {
          setError(null);
        }
      }}
    >
      <Button
        data-testid="colecciones-serie"
        variant="secondary"
        size="lg"
        className="text-foreground [--button-bg:color-mix(in_oklab,var(--foreground)_16%,transparent)] [--button-bg-hover:color-mix(in_oklab,var(--foreground)_26%,transparent)] lg:w-auto lg:px-6"
      >
        Colecciones
      </Button>
      <Dropdown.Popover placement="bottom end" className="min-w-[260px]">
        {/* selectionMode multiple mantiene el menú abierto al pulsar una
            Colección. «Crear nueva…» vive fuera del menú (como el formulario)
            para ser un botón normal, no una casilla: un MenuItem siempre es
            seleccionable y cerraba el popover al activarse. */}
        <Dropdown.Menu
          selectionMode="multiple"
          selectedKeys={rows.filter((r) => r.has).map((r) => r.id)}
          onSelectionChange={(keys) => {
            const next = keys === "all" ? new Set(rows.map((r) => r.id)) : new Set(keys);
            const changed = rows.find((r) => r.has !== next.has(r.id));
            if (changed) toggle(changed);
          }}
        >
          {rows.map((row) => (
            <Dropdown.Item key={row.id} id={row.id} textValue={row.name}>
              <Dropdown.ItemIndicator />
              <Label>{row.has ? `Ya está en ${row.name}` : row.name}</Label>
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
        <div className="px-3 pt-1 pb-2">
          <Button
            data-testid="crear-nueva-menu"
            variant="ghost"
            size="sm"
            fullWidth
            onPress={() => setCreating(true)}
          >
            Crear nueva…
          </Button>
        </div>
        {error ? (
          <p role="alert" className="px-3 pb-2 text-xs text-danger">
            {error}
          </p>
        ) : null}
      </Dropdown.Popover>
    </Dropdown>
    {/* El formulario de crear vive en un Modal propio: el Menu del Dropdown
        contiene el foco (FocusScope + typeahead) y no deja escribir en un
        TextField anidado. El Modal tiene su propio scope de foco y sí lo permite. */}
    <Modal.Backdrop isOpen={creating} onOpenChange={(v) => { if (!v) { setCreating(false); setError(null); } }}>
      <Modal.Container>
        <Modal.Dialog className="sm:max-w-sm">
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>Nueva Colección</Modal.Heading>
          </Modal.Header>
          <Modal.Body className="p-6">
            <form
              id="create-collection-form"
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                createAndAdd();
              }}
            >
              <TextField
                value={name}
                onChange={setName}
                isInvalid={Boolean(error)}
                isDisabled={pending}
                autoFocus
              >
                <Label>Nombre de la Colección</Label>
                <Input data-testid="nombre-coleccion-menu" placeholder="isekai" />
                <FieldError>{error}</FieldError>
              </TextField>
            </form>
          </Modal.Body>
          <Modal.Footer>
            <Button slot="close" variant="tertiary" isDisabled={pending}>
              Cancelar
            </Button>
            <Button
              form="create-collection-form"
              type="submit"
              isPending={pending}
              data-testid="crear-coleccion-menu"
            >
              Crear y añadir
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
    </>
  );
}
