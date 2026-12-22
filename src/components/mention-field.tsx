"use client";

import { Button, TextArea } from "@heroui/react";
import { type ComponentProps, createContext, type RefObject, useContext, useRef, useState } from "react";

/** El endpoint de participantes del Hilo que se está leyendo (#78). */
export const ParticipantsUrl = createContext("");

/** El `@…` que se está escribiendo justo antes del cursor. */
const TYPING = /(?<![\p{L}\p{N}_@.])@([a-z0-9_]*)$/iu;

/**
 * El `TextArea` de un Comentario con sugerencias al escribir `@` (#78).
 * ponytail: botones bajo el campo, se llega con Tab; un combobox sobre el cursor con flechas si se pide.
 */
export function MentionField({
  ref,
  value,
  onValueChange,
  ...props
}: Omit<ComponentProps<typeof TextArea>, "ref" | "value" | "onChange"> & {
  ref: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onValueChange: (value: string) => void;
}) {
  const url = useContext(ParticipantsUrl);
  const [people, setPeople] = useState<{ username: string }[] | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  /** `onChange` y `onSelect` llegan juntos: una sola petición a la vez. */
  const asking = useRef(false);

  function track(el: HTMLTextAreaElement) {
    const match = TYPING.exec(el.value.slice(0, el.selectionStart));
    setTyped(match ? match[1].toLowerCase() : null);
    // Se piden con el primer `@`; si falla, el siguiente lo reintenta y se puede escribir a mano.
    if (match && !people && !asking.current) {
      asking.current = true;
      void fetch(url)
        .then(async (res) => (res.ok ? setPeople((await res.json()).items) : undefined))
        .catch(() => {})
        .finally(() => {
          asking.current = false;
        });
    }
  }

  function pick(username: string) {
    const el = ref.current;
    if (!el || typed === null) return;
    el.setRangeText(`@${username} `, el.selectionStart - typed.length - 1, el.selectionStart, "end");
    onValueChange(el.value);
    setTyped(null);
    el.focus();
  }

  const matches = typed === null ? [] : (people ?? []).filter((p) => p.username.startsWith(typed)).slice(0, 5);

  return (
    <>
      <TextArea
        {...props}
        ref={ref}
        value={value}
        onChange={(event) => {
          onValueChange(event.target.value);
          track(event.target);
        }}
        onSelect={(event) => track(event.currentTarget)}
      />
      {/* Siempre montado: el foco sigue en el campo y sin esto las sugerencias no se anuncian. */}
      <p aria-live="polite" className="sr-only">
        {matches.length > 0 ? `Sugerencias de Mención: ${matches.length}` : ""}
      </p>
      {matches.length > 0 ? (
        <ul aria-label="Sugerencias de Mención" className="flex flex-wrap gap-3">
          {matches.map(({ username }) => (
            <li key={username}>
              <Button type="button" size="sm" variant="secondary" className="relative after:absolute after:-inset-1.5 after:content-[''] focus-visible:status-focused" onPress={() => pick(username)}>
                @{username}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
