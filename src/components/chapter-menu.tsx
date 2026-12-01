"use client";

import { AlertDialog, Button, Dropdown, Label } from "@heroui/react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

/**
 * Menú «⋯» de una casilla de Capítulo en la página de la Serie (#41): marcar o
 * desmarcar como Leído y marcar los anteriores, con confirmación. Tras cada
 * cambio la página se vuelve a pintar desde el servidor.
 */
export function ChapterMenu({
  slug,
  externalId,
  label,
  read,
  unreadBefore,
}: {
  slug: string;
  externalId: string;
  /** «Capítulo 12». */
  label: string;
  read: boolean;
  /** Capítulos anteriores aún no Leídos. */
  unreadBefore: number;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const url = `/api/series/${slug}/chapters/${externalId}/read`;

  // ponytail: sin aviso de error; un fallo (p. ej. sesión caducada) deja la casilla como estaba tras refrescar.
  const send = (method: "PUT" | "DELETE", query = "") =>
    startTransition(async () => {
      await fetch(url + query, { method });
      router.refresh();
      setConfirming(false);
    });

  const heading = unreadBefore === 1 ? "1 Capítulo como leído" : `${unreadBefore} Capítulos como leídos`;

  return (
    <>
      <Dropdown>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label={`Acciones del ${label}`}
          // Puntos en vertical: caben junto a números largos («17,15», «1234») en la casilla de 76 px.
          // Color y hover del <li>: el gris de `ghost` dejaba los puntos blancos sin contraste en «Nuevo».
          className="absolute top-1.5 right-0.5 size-6 min-w-6 rounded-md text-current hover:bg-current/10"
        >
          <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" className="size-4">
            <circle cx="8" cy="3" r="1.25" />
            <circle cx="8" cy="8" r="1.25" />
            <circle cx="8" cy="13" r="1.25" />
          </svg>
        </Button>
        <Dropdown.Popover placement="bottom end">
          <Dropdown.Menu
            onAction={(key) => (key === "previous" ? setConfirming(true) : send(read ? "DELETE" : "PUT"))}
          >
            <Dropdown.Item id="toggle" textValue={read ? "Desmarcar como leído" : "Marcar como leído"}>
              <Label>{read ? "Desmarcar como leído" : "Marcar como leído"}</Label>
            </Dropdown.Item>
            {unreadBefore > 0 ? (
              <Dropdown.Item id="previous" textValue="Marcar anteriores como leídos">
                <Label>Marcar anteriores como leídos</Label>
              </Dropdown.Item>
            ) : null}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>

      <AlertDialog.Backdrop isOpen={confirming} onOpenChange={setConfirming}>
        <AlertDialog.Container>
          <AlertDialog.Dialog className="sm:max-w-[400px]">
            <AlertDialog.Header>
              <AlertDialog.Heading>¿Marcar {heading}?</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p>Todos los anteriores al {label}. Puedes desmarcarlos uno a uno.</p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button slot="close" variant="tertiary">
                Cancelar
              </Button>
              <Button isPending={pending} onPress={() => send("PUT", "?previous=1")}>
                Marcar
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </>
  );
}
