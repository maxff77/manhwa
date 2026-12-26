"use client";

import { Avatar, Button, Input, Kbd, Label, Popover, Switch, TextField, ToggleButton, Toolbar, Tooltip } from "@heroui/react";
import type { Editor } from "@tiptap/core";
import { createContext, type FormEvent, type ReactNode, useContext, useEffect, useId, useLayoutEffect, useReducer, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { MAX_BODY, safeHref } from "@/lib/comment-format";

/** Lo que todo el Hilo comparte con sus Comentarios y editores. */
export const ThreadContext = createContext({
  /** Quien mira es Moderador (#80): ve Ocultar, Restaurar y Eliminar en cada Comentario. */
  moderator: false,
  /** Las cuentas con menos de 24 h no ponen enlaces; el servidor lo vuelve a comprobar. */
  canLink: false,
  /** A dónde volver tras Entrar: la página de este Hilo. */
  next: "/",
  /** El endpoint de participantes del Hilo (#78). */
  participants: "",
  /** Lo dice el lector de pantalla: la caja que publicó puede haberse cerrado ya. */
  announce: (_text: string) => {},
});

export interface Attached {
  file: File;
  spoiler: boolean;
}

/** El `@…` que se está escribiendo justo antes del cursor. */
const TYPING = /(?<![\p{L}\p{N}_@.])@([a-z0-9_]*)$/iu;

function Icon({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}
const ICONS = {
  bold: "M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z",
  italic: "M11 5h6M7 19h6M14 5l-4 14",
  link: "M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.3 1.3M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.3-1.3",
  spoiler: "M4 4l16 16M10 5.2A9.6 9.6 0 0 1 12 5c5 0 8.5 4 9.5 7a12 12 0 0 1-2.6 3.9M6.4 6.8A12.3 12.3 0 0 0 2.5 12c1 3 4.5 7 9.5 7a9.7 9.7 0 0 0 4.8-1.3M9.9 9.9a3 3 0 0 0 4.2 4.2",
  image: "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM4 16l4.5-4.5 4 4 2.5-2.5 5 5M15 9h.01",
};

/** Qué hace un botón y su atajo, al pasar el ratón o llegar con el teclado. */
function Hint({ text, keys, children }: { text: string; keys?: string; children: ReactNode }) {
  return (
    <Tooltip delay={500} closeDelay={0}>
      {children}
      <Tooltip.Content className="flex items-center gap-2 font-medium">
        {text}
        {keys ? <Kbd className="h-5 px-1.5 text-xs">{`${/Mac|iP/.test(navigator.platform) ? "⌘" : "Ctrl "}${keys}`}</Kbd> : null}
      </Tooltip.Content>
    </Tooltip>
  );
}

/** Mismo truco para los botones con texto. */
const tall = "relative after:absolute after:-inset-y-1.5 after:inset-x-0 after:content-['']";
/** 36 px (32 en escritorio) a la vista y 44 px de alto para el dedo. */
const tool = "relative text-muted after:absolute after:-inset-y-1.5 after:inset-x-0 after:content-[''] data-[selected=true]:bg-default data-[selected=true]:text-foreground data-[selected=true]:shadow-[inset_0_0_0_1px_var(--accent)] focus-visible:status-focused";

/** Las personas del Hilo que encajan con el `@…` a medias. Se piden con el primer `@`; si falla, el siguiente lo reintenta. */
function useMentions(typed: string | null) {
  const { participants } = useContext(ThreadContext);
  const [people, setPeople] = useState<{ username: string; image: string | null }[] | null>(null);
  const asking = useRef(false);
  useEffect(() => {
    if (typed === null || people || asking.current) return;
    asking.current = true;
    void fetch(participants)
      .then(async (res) => (res.ok ? setPeople((await res.json()).items) : undefined))
      .catch(() => {})
      .finally(() => {
        asking.current = false;
      });
  }, [typed, people, participants]);
  return typed === null ? [] : (people ?? []).filter((p) => p.username.startsWith(typed)).slice(0, 5);
}

/**
 * La caja de escribir: la misma para comentar, responder y editar. Empieza como un campo de
 * texto normal y, al tocarlo, se descarga el editor con formato y ocupa su sitio con lo ya
 * escrito. Si no se puede descargar (sin conexión), el campo sigue sirviendo.
 */
export function CommentEditor({
  label,
  placeholder,
  send,
  initial = "",
  autoFocus = false,
  withImage = false,
  onDraft,
  onCancel,
  onSend,
}: {
  label: string;
  placeholder: string;
  /** El texto del botón: «Publicar», «Guardar». */
  send: string;
  initial?: string;
  autoFocus?: boolean;
  withImage?: boolean;
  onDraft?: (body: string) => void;
  onCancel?: () => void;
  /** null: enviado, la caja se vacía. Un texto: qué falló; el borrador se queda. */
  onSend: (body: string, image: Attached | null) => Promise<string | null>;
}) {
  const { canLink } = useContext(ThreadContext);
  const [body, setBody] = useState(initial);
  const [open, setOpen] = useState(autoFocus || initial !== "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [image, setImage] = useState<Attached | null>(null);
  const [linking, setLinking] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const box = useRef<HTMLFormElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const plain = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const loading = useRef(false);
  const composing = useRef(false);

  const change = (next: string) => {
    setBody(next);
    setError("");
    onDraft?.(next);
  };
  const left = MAX_BODY - [...body].length;
  const empty = body.trim() === "";

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (pending || empty || left < 0) return;
    setPending(true);
    setError("");
    const problem = await onSend(body, image);
    setPending(false);
    if (problem !== null) return setError(problem);
    // Al responder o editar, la caja ya se cerró con su editor.
    if (onCancel) return;
    change("");
    setImage(null);
    // Se recoge y suelta el foco: en el móvil el teclado baja y se ve lo publicado.
    setOpen(false);
    editor?.chain().clearContent().blur().run();
  }

  // Menciones: lo que hay entre el `@` y el cursor, en el párrafo donde se escribe.
  const listId = useId();
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const { from, empty: collapsed, $from } = editor?.state.selection ?? {};
  const match = collapsed && $from && editor?.isFocused ? TYPING.exec($from.parent.textBetween(0, $from.parentOffset)) : null;
  const at = match ? from! - match[0].length : null;
  const people = useMentions(match && at !== dismissed ? match[1].toLowerCase() : null);
  const chosen = people[Math.min(active, people.length - 1)];
  const list = useRef<HTMLUListElement>(null);
  const pick = (username: string) => {
    setActive(0);
    editor?.chain().focus().insertContentAt({ from: at!, to: from! }, { type: "text", text: `@${username} ` }).run();
  };
  useLayoutEffect(() => {
    if (!editor) return;
    if (chosen) editor.view.dom.setAttribute("aria-activedescendant", `${listId}-${chosen.username}`);
    else editor.view.dom.removeAttribute("aria-activedescendant");
    if (!list.current || !box.current || at === null) return;
    // Bajo el `@`, sin salirse por la derecha de la caja; encima si abajo la taparía el teclado.
    const cursor = editor.view.coordsAtPos(at);
    const frame = box.current.getBoundingClientRect();
    const screen = window.visualViewport!;
    const height = list.current.offsetHeight;
    const above = cursor.bottom + 14 + height > screen.offsetTop + screen.height;
    list.current.style.top = `${above ? cursor.top - frame.top - 6 - height : cursor.bottom - frame.top + 6}px`;
    list.current.style.left = `${Math.max(0, Math.min(cursor.left - frame.left, frame.width - list.current.offsetWidth))}px`;
  });

  function onKeyDown(event: KeyboardEvent): boolean {
    if (!chosen) return false;
    const step = { ArrowDown: 1, ArrowUp: people.length - 1 }[event.key];
    if (step) setActive((i) => (Math.min(i, people.length - 1) + step) % people.length);
    else if (event.key === "Enter" || event.key === "Tab") pick(chosen.username);
    else if (event.key === "Escape") setDismissed(at);
    else return false;
    return true;
  }

  const askLink = () => (canLink ? setLinking(true) : setError("Podrás poner enlaces cuando tu cuenta cumpla 24 h."));

  // El editor se monta una vez: sus avisos leen siempre lo último.
  const latest = useRef({ change, submit, onKeyDown, askLink });
  useLayoutEffect(() => {
    latest.current = { change, submit, onKeyDown, askLink };
  });

  async function load() {
    setOpen(true);
    if (loading.current) return;
    loading.current = true;
    const rich = await import("@/lib/comment-rich-text").catch(() => null);
    const field = plain.current;
    // A mitad de una palabra con teclado predictivo, el cambio la partiría.
    if (field && composing.current) await new Promise((done) => field.addEventListener("compositionend", done, { once: true }));
    if (!rich || !field || !host.current) {
      loading.current = false;
      return;
    }
    const mounted = rich.mountEditor(host.current, {
      body: field.value,
      label,
      canLink,
      onChange: (next) => latest.current.change(next),
      onKeyDown: (event) => latest.current.onKeyDown(event),
      onSend: () => void latest.current.submit(),
      onLink: () => latest.current.askLink(),
    });
    mounted.on("transaction", redraw);
    mounted.on("focus", () => setOpen(true));
    mounted.on("blur", redraw);
    const focused = document.activeElement === field;
    const caret = field.selectionStart;
    flushSync(() => setEditor(mounted));
    // Con marcas en el texto las posiciones no coinciden: al final.
    const same = mounted.state.doc.textBetween(0, mounted.state.doc.content.size, "\n") === field.value;
    // Cada línea es un párrafo: cerrarlo y abrir el siguiente ocupa dos posiciones, no una.
    if (!focused) return;
    mounted.commands.focus(same ? 1 + caret + (field.value.slice(0, caret).match(/\n/g)?.length ?? 0) : "end");
    // Tiptap espera al fotograma siguiente para enfocar, y lo que se teclea mientras tanto se perdería.
    mounted.view.focus();
  }
  useEffect(() => () => editor?.destroy(), [editor]);

  // Al abrirse, al crecer con lo escrito o al salir el teclado, las herramientas y «Publicar» siguen a la vista.
  useEffect(() => {
    if (!open) return;
    const [frame, screen] = [box.current!, window.visualViewport!];
    const reveal = () => {
      if (!frame.contains(document.activeElement)) return;
      const { top, bottom } = frame.getBoundingClientRect();
      const over = bottom + 12 - screen.offsetTop - screen.height;
      // Sin esconder por arriba (bajo la cabecera) lo que se gana por abajo.
      const room = top - screen.offsetTop - 72;
      if (over > 0 && room > 0) window.scrollBy({ top: Math.min(over, room) });
    };
    const watcher = new ResizeObserver(reveal);
    watcher.observe(frame);
    screen.addEventListener("resize", reveal);
    return () => {
      watcher.disconnect();
      screen.removeEventListener("resize", reveal);
    };
  }, [open]);

  // «Editar» sale de un menú, y hasta que termina de cerrarse el resto de la página no admite foco: se insiste.
  useLayoutEffect(() => {
    if (!autoFocus) return;
    let frame = 0;
    let tries = 0;
    const attempt = () => {
      const field = plain.current;
      if (!field || document.activeElement === field) return;
      field.focus();
      // Se sigue escribiendo donde acaba el texto; de serie el cursor cae al principio.
      field.setSelectionRange(field.value.length, field.value.length);
      if (tries++ < 60) frame = requestAnimationFrame(attempt);
    };
    attempt();
    return () => cancelAnimationFrame(frame);
  }, [autoFocus]);

  const mark = (name: "bold" | "italic" | "spoiler", title: string, hint: string, keys?: string) => (
    <Hint text={hint} keys={keys}>
      <ToggleButton
        isIconOnly={name !== "spoiler"}
        size="sm"
        variant="ghost"
        aria-label={title}
        isDisabled={!editor}
        isSelected={editor?.isActive(name) ?? false}
        onChange={() => editor?.chain().focus().toggleMark(name).run()}
        className={`${tool} ${name === "spoiler" ? "min-w-9 gap-1.5 px-2 sm:min-w-8" : ""}`}
      >
        <Icon d={ICONS[name]} />
        {/* La herramienta propia de un sitio de lectura: con sitio, se lee su nombre. */}
        {name === "spoiler" ? <span className={`hidden ${onCancel ? "@min-[27rem]:inline" : "@min-[21.5rem]:inline"}`}>Spoiler</span> : null}
      </ToggleButton>
    </Hint>
  );

  return (
    <form
      ref={box}
      onSubmit={submit}
      className="relative flex flex-col rounded-lg border border-(--field-border) bg-field text-field-foreground shadow-field transition-shadow duration-150 focus-within:border-accent focus-within:shadow-[inset_0_0_0_1px_var(--accent)] motion-reduce:transition-none"
    >
      {/* 16 px en el móvil: con menos, iOS amplía la página al escribir. */}
      <div className={`relative text-base leading-relaxed sm:text-[0.9375rem] ${open ? "min-h-20" : ""}`}>
        {editor ? null : (
          <textarea
            ref={plain}
            rows={open ? 3 : 1}
            aria-label={label}
            value={body}
            onChange={(event) => change(event.target.value)}
            onFocus={() => void load()}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
            className="block w-full resize-none bg-transparent px-3 py-2.5 outline-none"
          />
        )}
        <div ref={host} hidden={!editor} className={`comment-field ${open ? "[--field-height:5rem]" : ""}`} />
        {empty && body === "" ? (
          <span aria-hidden="true" className="pointer-events-none absolute top-2.5 left-3 text-field-placeholder">
            {placeholder}
          </span>
        ) : null}
      </div>

      {/* Siempre montado: el foco sigue en el campo y sin esto las sugerencias no se anuncian. */}
      <p aria-live="polite" className="sr-only">
        {people.length > 0 ? `Sugerencias de Mención: ${people.length}` : ""}
      </p>
      {people.length > 0 ? (
        <ul
          ref={list}
          role="listbox"
          aria-label="Sugerencias de Mención"
          className="absolute z-20 min-w-52 rounded-3xl bg-overlay p-1 shadow-overlay"
          // Sin esto el campo pierde el foco antes de elegir.
          onMouseDown={(event) => event.preventDefault()}
        >
          {people.map(({ username, image: avatar }) => (
            <li
              key={username}
              id={`${listId}-${username}`}
              role="option"
              aria-selected={username === chosen.username}
              onClick={() => pick(username)}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-2xl px-2 text-sm font-medium hover:bg-default aria-selected:bg-default sm:min-h-9"
            >
              <Avatar size="sm" aria-hidden="true" className="size-6 text-[0.6875rem]">
                {avatar ? <Avatar.Image alt="" src={avatar} referrerPolicy="no-referrer" /> : null}
                <Avatar.Fallback>{username.charAt(0).toUpperCase()}</Avatar.Fallback>
              </Avatar>
              @{username}
            </li>
          ))}
        </ul>
      ) : null}

      {image ? (
        <Preview image={image} onSpoiler={(spoiler) => setImage({ ...image, spoiler })} onRemove={() => setImage(null)} />
      ) : null}
      {error ? (
        <p role="alert" className="px-3 pb-2 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {open ? (
        <div className="@container flex flex-wrap items-center gap-x-2 gap-y-2 px-1.5 pb-1.5 transition-opacity duration-150 ease-out starting:opacity-0 motion-reduce:transition-none">
          {/* El ratón y el dedo no se llevan el foco: en el móvil, cada pulsación cerraría el teclado y se
              perderían letras. En captura: los botones de React Aria no dejan subir el evento. */}
          <div onMouseDownCapture={(event) => event.preventDefault()}>
            <Toolbar aria-label="Formato" className="gap-0.5">
              {mark("bold", "Negrita", "Negrita", "B")}
              {mark("italic", "Cursiva", "Cursiva", "I")}
              {canLink && editor ? (
                <LinkButton editor={editor} isOpen={linking} onOpenChange={setLinking} />
              ) : (
                <Hint text="Enlace" keys="K">
                  <Button isIconOnly size="sm" variant="ghost" aria-label="Enlace" isDisabled={!editor} className={tool} onPress={askLink}>
                    <Icon d={ICONS.link} />
                  </Button>
                </Hint>
              )}
              {withImage ? (
                <Hint text={image ? "Cambiar imagen" : "Adjuntar imagen"}>
                  <Button isIconOnly size="sm" variant="ghost" aria-label={image ? "Cambiar imagen" : "Adjuntar imagen"} className={tool} onPress={() => picker.current?.click()}>
                    <Icon d={ICONS.image} />
                  </Button>
                </Hint>
              ) : null}
              {mark("spoiler", "Spoiler", "Tapa lo seleccionado hasta que lo pulsen")}
            </Toolbar>
          </div>
          {withImage ? (
            <input
              ref={picker}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) setImage({ file, spoiler: image?.spoiler ?? false });
                setError("");
                // Vacío: tras «Quitar» se puede volver a elegir el mismo archivo.
                event.target.value = "";
              }}
            />
          ) : null}
          <div className="ml-auto flex items-center gap-2">
            {left <= 200 ? (
              <span className={`text-xs tabular-nums ${left < 0 ? "font-semibold text-danger" : "text-muted"}`}>
                {left < 0 ? `Sobran ${-left}` : `Quedan ${left}`}
              </span>
            ) : image && empty ? (
              <span className="text-xs text-muted">Añade un texto</span>
            ) : null}
            {onCancel ? (
              <Button type="button" variant="ghost" size="sm" className={`focus-visible:status-focused ${tall}`} onPress={onCancel}>
                Cancelar
              </Button>
            ) : null}
            <Hint text={send} keys="↵">
              <Button type="submit" size="sm" className={tall} isPending={pending} isDisabled={empty || left < 0}>
                {send}
              </Button>
            </Hint>
          </div>
        </div>
      ) : null}
    </form>
  );
}

/** Poner, cambiar o quitar el enlace de lo seleccionado. */
function LinkButton({ editor, isOpen, onOpenChange }: { editor: Editor; isOpen: boolean; onOpenChange: (open: boolean) => void }) {
  const active = editor.isActive("link");
  return (
    <Popover
      isOpen={isOpen}
      onOpenChange={(open) => {
        onOpenChange(open);
        // Al cerrarlo sin aplicar se sigue escribiendo.
        if (!open) editor.commands.focus();
      }}
    >
      <Hint text="Enlace" keys="K">
        <Button isIconOnly size="sm" variant="ghost" aria-label="Enlace" data-selected={active || undefined} className={tool}>
          <Icon d={ICONS.link} />
        </Button>
      </Hint>
      <Popover.Content placement="top start">
        <Popover.Dialog aria-label="Enlace" className="w-72 p-3">
          <LinkForm editor={editor} active={active} onDone={() => onOpenChange(false)} />
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

function LinkForm({ editor, active, onDone }: { editor: Editor; active: boolean; onDone: () => void }): ReactNode {
  const [url, setUrl] = useState<string>(editor.getAttributes("link").href ?? "");
  const [wrong, setWrong] = useState(false);

  function apply() {
    // «ejemplo.com» también vale: se completa con https.
    const href = safeHref(url) ?? safeHref(`https://${url}`);
    if (!href || !new URL(href).hostname.includes(".")) return setWrong(true);
    onDone();
    const chain = editor.chain().focus();
    if (editor.state.selection.empty && !active) {
      chain.insertContent([{ type: "text", text: url.trim(), marks: [{ type: "link", attrs: { href } }] }, { type: "text", text: " " }]).run();
    } else chain.extendMarkRange("link").setLink({ href }).run();
  }

  // Sin <form>: los eventos de React cruzan el portal y su submit publicaría el Comentario.
  return (
    <div className="flex flex-col gap-3">
      <TextField
        fullWidth
        autoFocus
        type="url"
        value={url}
        onChange={(next) => {
          setUrl(next);
          setWrong(false);
        }}
        onKeyDown={(event) => {
          // React Aria se queda la tecla si no se dice lo contrario, y Escape no cerraría el cuadro.
          if (event.key !== "Enter") return event.continuePropagation();
          event.preventDefault();
          apply();
        }}
      >
        <Label>Dirección</Label>
        <Input variant="secondary" placeholder="https://" />
      </TextField>
      {wrong ? (
        <p role="alert" className="text-sm text-danger">
          Escribe una dirección completa, como https://ejemplo.com.
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        {active ? (
          <Button
            size="sm"
            variant="tertiary"
            onPress={() => {
              onDone();
              editor.chain().focus().extendMarkRange("link").unsetLink().run();
            }}
          >
            Quitar enlace
          </Button>
        ) : null}
        <Button size="sm" isDisabled={url.trim() === ""} onPress={apply}>
          Aplicar
        </Button>
      </div>
    </div>
  );
}

/** La imagen elegida, antes de publicar: así se ve si el archivo es el que tocaba. */
function Preview({ image: { file, spoiler }, onSpoiler, onRemove }: { image: Attached; onSpoiler: (spoiler: boolean) => void; onRemove: () => void }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return (
    <div className="mx-3 mb-3 flex items-center gap-3">
      <span className="block size-20 shrink-0 overflow-hidden rounded-lg bg-default">
        {url ? <img src={url} alt={`Vista previa de ${file.name}`} className={`size-full object-cover transition-[filter] duration-200 motion-reduce:transition-none ${spoiler ? "blur-md" : ""}`} /> : null}
      </span>
      <div className="flex min-w-0 flex-col items-start gap-1">
        <span className="max-w-full truncate text-sm text-muted">{file.name}</span>
        <div className="flex flex-wrap items-center gap-x-3">
          <Switch size="sm" isSelected={spoiler} onChange={onSpoiler}>
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              Tapar como spoiler
            </Switch.Content>
          </Switch>
          <Button type="button" variant="ghost" size="sm" className={`focus-visible:status-focused ${tall}`} onPress={onRemove}>
            Quitar
          </Button>
        </div>
      </div>
    </div>
  );
}
