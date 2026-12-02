"use client";

import { Button, FieldError, Input, Label, TextField } from "@heroui/react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

/**
 * Crear una Colección vacía desde la Biblioteca (#45). El botón abre un campo
 * inline; al confirmar crea y navega a la página de la Colección. El error del
 * servidor (nombre repetido, tope) se muestra aquí mismo.
 */
export function NewCollection() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const create = () =>
    startTransition(async () => {
      setError(null);
      const response = await fetch("/api/collections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? "No se pudo crear la Colección");
        return;
      }
      const { id } = (await response.json()) as { id: string };
      router.push(`/biblioteca/colecciones/${id}`);
    });

  if (!open) {
    return (
      <Button data-testid="nueva-coleccion" variant="secondary" onPress={() => setOpen(true)}>
        Nueva Colección
      </Button>
    );
  }

  return (
    <form
      className="flex max-w-sm flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        create();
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
        <Input data-testid="nombre-coleccion" placeholder="isekai" />
        <FieldError>{error}</FieldError>
      </TextField>
      <div className="flex gap-2">
        <Button type="submit" isPending={pending} data-testid="crear-coleccion">
          Crear
        </Button>
        <Button
          variant="tertiary"
          isDisabled={pending}
          onPress={() => {
            setOpen(false);
            setName("");
            setError(null);
          }}
        >
          Cancelar
        </Button>
      </div>
    </form>
  );
}
