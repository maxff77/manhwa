"use client";

import { Button, FieldError, Input, Label, Modal, TextField } from "@heroui/react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

/**
 * Crear una Colección vacía desde la Biblioteca (#45, #49). La tarjeta de la
 * rejilla (o el botón del estado vacío) abre un diálogo para el nombre; al
 * crear abre la Colección en «Editar» con el buscador listo. El error del
 * servidor (nombre repetido, tope) se muestra en el propio diálogo.
 */
export function NewCollection({ tile = false }: { tile?: boolean }) {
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
      router.push(`/biblioteca/colecciones/${id}?editar`);
    });

  return (
    <>
      {tile ? (
        <button
          type="button"
          data-testid="nueva-coleccion"
          onClick={() => setOpen(true)}
          className="group flex w-full flex-col gap-2 rounded-lg text-left text-foreground outline-none focus-visible:status-focused"
        >
          <span className="grid aspect-2/3 w-full place-items-center rounded-lg border border-dashed border-border text-muted transition-[scale,color,border-color] duration-160 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:border-foreground/40 group-hover:text-foreground group-active:scale-[0.98] motion-reduce:transition-none">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="size-7">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </span>
          <span className="text-sm leading-snug font-medium">Nueva Colección</span>
        </button>
      ) : (
        <Button data-testid="nueva-coleccion" variant="secondary" onPress={() => setOpen(true)}>
          Nueva Colección
        </Button>
      )}
      <Modal.Backdrop
        isOpen={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            setName("");
            setError(null);
          }
        }}
      >
        <Modal.Container>
          <Modal.Dialog className="sm:max-w-sm">
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading>Nueva Colección</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="p-6">
              <form
                id="new-collection-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  create();
                }}
              >
                <TextField value={name} onChange={setName} isInvalid={Boolean(error)} isDisabled={pending} autoFocus>
                  <Label>Nombre de la Colección</Label>
                  <Input data-testid="nombre-coleccion" placeholder="isekai" />
                  <FieldError>{error}</FieldError>
                </TextField>
              </form>
            </Modal.Body>
            <Modal.Footer>
              <Button slot="close" variant="tertiary" isDisabled={pending}>
                Cancelar
              </Button>
              <Button form="new-collection-form" type="submit" isPending={pending} data-testid="crear-coleccion">
                Crear
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}
