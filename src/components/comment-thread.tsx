"use client";

import {
  AlertDialog,
  Avatar,
  Button,
  Checkbox,
  Chip,
  Spinner,
  ToggleButton,
  ToggleButtonGroup,
  toast,
} from "@heroui/react";
import NextLink from "next/link";
import { createContext, type FormEvent, Fragment, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";

import { MentionField, ParticipantsUrl } from "@/components/mention-field";
import { ReportButton } from "@/components/report-dialog";
import { UsernameDialog } from "@/components/username-dialog";
import { authClient } from "@/lib/auth-client";
import { EDIT_WINDOW_MS } from "@/lib/comment-edit";
import { timeAgo } from "@/lib/format";
import { MENTION } from "@/lib/mentions";
import { REACTIONS, type ReactionSummary, type ReactionType } from "@/lib/reactions";
import { enableCommentPush, pushMessage } from "@/lib/push-client";

interface CommentNode {
  id: string;
  body: string;
  status: "VISIBLE" | "HIDDEN" | "DELETED";
  createdAt: string;
  editedAt: string | null;
  replyCount: number;
  reactions: ReactionSummary["reactions"];
  myReaction: ReactionSummary["myReaction"];
  replies: CommentNode[];
  mentions: string[];
  image: { url: string; spoiler: boolean } | null;
  author: { username: string | null; image: string | null; isModerator: boolean } | null;
}

/** Nivel donde se corta la sangría (docs/specs/comments.md): 4 en escritorio, 3 bajo 640 px. */
function useCut() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return narrow ? 3 : 4;
}

type Sort = "new" | "best";

const ERRORS: Record<string, string> = {
  EMPTY_BODY: "Escribe algo antes de publicar.",
  BODY_TOO_LONG: "El Comentario pasa de 2.000 caracteres. Acórtalo para publicarlo.",
  TOO_MANY_MENTIONS: "Puedes mencionar hasta 5 Usuarios distintos por Comentario.",
  COMMENTS_BLOCKED: "Un Moderador bloqueó los comentarios de tu cuenta.",
  ACCOUNT_TOO_NEW: "Podrás adjuntar imágenes cuando tu cuenta cumpla 24 h.",
  IMAGE_TOO_LARGE: "La imagen pasa de 5 MB. Elige una más ligera.",
  INVALID_IMAGE: "Solo se admite una imagen JPEG, PNG o WebP sin animación.",
  EDIT_WINDOW_CLOSED: "Pasaron los 15 minutos para editar este Comentario.",
};

/** Quien mira es Moderador (#80): ve Ocultar, Restaurar y Eliminar en cada Comentario. */
const IsModerator = createContext(false);

const segment = "data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground";
/** Acciones bajo un Comentario; el `after` agranda la zona táctil. */
const itemAction = "relative -ml-2 self-start text-muted after:absolute after:-inset-2.5 after:content-[''] focus-visible:status-focused";

/** Texto plano con spoilers `>!así!<` y Menciones. Se pinta como nodos de texto: nada se interpreta como HTML. */
function Body({ text, mentions }: { text: string; mentions: string[] }) {
  // Con un grupo de captura, los trozos impares son lo capturado. Solo se resalta un username que existe (#78).
  const marked = (chunk: string) =>
    chunk.split(MENTION).map((part, i) =>
      i % 2 === 0 ? (
        part
      ) : mentions.includes(part.toLowerCase()) ? (
        <mark key={i} className="rounded-sm bg-surface-tertiary px-0.5 font-semibold text-foreground">
          @{part}
        </mark>
      ) : (
        `@${part}`
      ),
    );
  return (
    <p className="text-[0.9375rem] leading-relaxed break-words whitespace-pre-wrap">
      {text.split(/>!([\s\S]+?)!</).map((part, i) => (i % 2 ? <Spoiler key={i}>{marked(part)}</Spoiler> : <Fragment key={i}>{marked(part)}</Fragment>))}
    </p>
  );
}

function Spoiler({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  // Sin revelar, el texto no está en el DOM: ni el lector de pantalla ni «buscar» lo adelantan.
  return open ? (
    <span className="rounded-sm bg-surface-tertiary px-1">{children}</span>
  ) : (
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-label="Mostrar spoiler"
      className="cursor-pointer rounded-sm bg-default px-2 text-sm font-medium outline-none focus-visible:status-focused"
    >
      Spoiler
    </button>
  );
}

/** Reacciones de un Comentario (#74) o de Hilo (#76): botones para quien puede reaccionar, solo conteos para el resto. */
function Reactions({
  name,
  url,
  summary,
  canReact,
  onChange,
}: {
  name: string;
  url: string;
  summary: ReactionSummary;
  canReact: boolean;
  onChange: (summary: ReactionSummary) => void;
}) {
  const busy = useRef(false);
  const types = Object.keys(REACTIONS) as ReactionType[];
  const label = (type: ReactionType) => `${REACTIONS[type]}${summary.reactions[type] ? ` ${summary.reactions[type]}` : ""}`;

  async function react(type: ReactionType | undefined) {
    if (busy.current) return;
    busy.current = true;
    const res = await fetch(url, {
      method: type ? "PUT" : "DELETE",
      headers: { "Content-Type": "application/json" },
      body: type ? JSON.stringify({ type }) : undefined,
    }).catch(() => null);
    const data = res?.ok ? await res.json().catch(() => null) : null;
    busy.current = false;
    if (!data) return toast.danger("No se pudo guardar tu Reacción. Recarga la página e inténtalo de nuevo.");
    onChange(data);
  }

  if (!canReact) {
    const used = types.filter((type) => summary.reactions[type]);
    return used.length > 0 ? (
      <ul aria-label={name} className="flex gap-3 text-sm text-muted tabular-nums">
        {used.map((type) => (
          <li key={type}>{label(type)}</li>
        ))}
      </ul>
    ) : null;
  }
  return (
    <ToggleButtonGroup
      aria-label={name}
      size="sm"
      isDetached
      className="flex-wrap"
      selectionMode="single"
      selectedKeys={summary.myReaction ? [summary.myReaction] : []}
      onSelectionChange={(keys) => void react([...keys][0] as ReactionType | undefined)}
    >
      {types.map((type) => (
        <ToggleButton
          key={type}
          id={type}
          className={`${segment} relative tabular-nums after:absolute after:inset-x-0 after:-inset-y-2 after:content-['']`}
        >
          {label(type)}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

/** Barra de Reacción de Hilo (#76). Sin conexión o con error no se pinta: el Hilo ya avisa. */
function ThreadReactions({ url, canReact }: { url: string; canReact: boolean }) {
  const [summary, setSummary] = useState<ReactionSummary | null>(null);
  useEffect(() => {
    void fetch(url)
      .then(async (res) => (res.ok ? setSummary(await res.json()) : undefined))
      .catch(() => {});
  }, [url]);
  return summary ? (
    <Reactions name="Reacción de Hilo" url={url} summary={summary} canReact={canReact} onChange={setSummary} />
  ) : null;
}

/**
 * Un Comentario y su rama (#73). `depth` es su nivel dentro de la raíz actual
 * (1 = raíz); al llegar al corte, sus Respuestas se abren como hilo propio.
 * ponytail: el estado de la rama vive en el nodo (props copiadas a estado, sin resincronizar;
 * recargar el Hilo lo remonta). Un store por id si hace falta caché al volver de «continuar».
 */
function Item({
  node: initial,
  depth,
  cut,
  now,
  me,
  signedIn,
  autoOpen,
  onContinue,
  onRemoved,
  onStale,
}: {
  autoOpen?: boolean;
  node: CommentNode;
  depth: number;
  cut: number;
  now: number;
  /** Solo el autor ve «Eliminar» (#72); el servidor lo vuelve a comprobar. */
  me: string | null;
  signedIn: boolean | null;
  onContinue: (node: CommentNode) => void;
  /** Sin Respuestas el nodo desaparece del padre; con ellas queda como lápida. */
  onRemoved: (id: string, tombstone: boolean) => void;
  /** Tras un fallo al eliminar: recarga el Hilo para mostrar el estado real. */
  onStale: () => void;
}) {
  const [node, setNode] = useState(initial);
  const [replies, setReplies] = useState<CommentNode[]>(initial.replies);
  const [cursor, setCursor] = useState<string | null>(null);
  // Con vista previa, el resto se pide al abrir: se parte de la página 1 ya vista.
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [replying, setReplying] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const mine = me !== null && node.author?.username === me;
  const moderator = useContext(IsModerator);

  async function toggleHidden() {
    const hide = node.status === "VISIBLE";
    const res = await fetch(`/api/comments/${node.id}/moderation`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: hide ? "hide" : "restore" }),
    }).catch(() => null);
    if (!res?.ok) {
      toast.danger("No se pudo moderar el Comentario. Inténtalo de nuevo.");
      return onStale();
    }
    const status = hide ? "HIDDEN" : "VISIBLE";
    Object.assign(initial, { status });
    setNode((n) => ({ ...n, status }));
  }

  async function more() {
    setLoading(true);
    // La primera vez, vista previa + 10 desde el principio; después, de 10 en 10 desde el cursor.
    const query = new URLSearchParams(loaded && cursor ? { cursor } : { limit: String(replies.length + 10) });
    const res = await fetch(`/api/comments/${node.id}/replies?${query}`).catch(() => null);
    const data = res?.ok ? await res.json().catch(() => null) : null;
    setLoading(false);
    if (!data) return toast.danger("No se pudieron cargar las Respuestas.");
    setReplies((prev) => {
      const seen = new Set(prev.map((n) => n.id));
      return [...prev, ...(data.items as CommentNode[]).filter((n) => !seen.has(n.id))];
    });
    setCursor(data.nextCursor);
    setLoaded(true);
  }

  // Al abrir «continuar este hilo», la raíz trae sus Respuestas sin pedir otro clic.
  useEffect(() => {
    if (autoOpen && replies.length === 0 && node.replyCount > 0) void more();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const allShown = loaded ? cursor === null : replies.length >= node.replyCount;
  const hidden = Math.max(0, node.replyCount - replies.length);

  async function remove() {
    setPending(true);
    const res = await fetch(`/api/comments/${node.id}`, { method: "DELETE" }).catch(() => null);
    setPending(false);
    if (res?.status === 204) {
      setConfirming(false);
      if (node.replyCount > 0) setNode((n) => ({ ...n, status: "DELETED", body: "" }));
      onRemoved(node.id, node.replyCount > 0);
    } else {
      toast.danger("No se pudo eliminar el Comentario. Inténtalo de nuevo.");
      setConfirming(false);
      onStale();
    }
  }

  // El reloj es el del navegador: solo decide si se ofrece; el servidor manda.
  const editable = mine && node.status === "VISIBLE" && now - Date.parse(node.createdAt) < EDIT_WINDOW_MS;

  const name = node.author?.username ? `@${node.author.username}` : "Usuario eliminado";
  const article = (
    <article id={`comentario-${node.id}`} className="flex scroll-mt-20 gap-3 py-4">
      <Avatar size="sm" aria-hidden="true">
        {node.author?.image ? <Avatar.Image alt="" src={node.author.image} referrerPolicy="no-referrer" /> : null}
        <Avatar.Fallback>{(node.author?.username ?? "?").charAt(0).toUpperCase()}</Avatar.Fallback>
      </Avatar>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-x-2 text-sm">
          <span className="font-semibold break-all">{name}</span>
          {node.author?.isModerator ? <Chip size="sm">MOD</Chip> : null}
          <time dateTime={node.createdAt} className="text-xs text-muted">
            {timeAgo(new Date(node.createdAt), now)}
          </time>
          {node.editedAt && node.status !== "DELETED" ? <span className="text-xs text-muted">editado</span> : null}
        </p>
        {node.status === "HIDDEN" ? <p className="text-xs text-muted">Oculto por moderación</p> : null}
        {node.status === "DELETED" ? (
          <p className="text-sm text-muted">Comentario eliminado</p>
        ) : editing ? (
          <Editor
            id={node.id}
            initial={node.body}
            onCancel={() => setEditing(false)}
            onStale={() => {
              setEditing(false);
              onStale();
            }}
            onSaved={(saved) => {
              // También en el objeto del padre, como las Reacciones.
              Object.assign(initial, saved);
              setNode((n) => ({ ...n, ...saved }));
              setEditing(false);
            }}
          />
        ) : (
          <Body text={node.body} mentions={node.mentions} />
        )}
        {node.image && node.status !== "DELETED" ? <Attachment {...node.image} alt={`Imagen adjunta de ${name}`} /> : null}
        {node.status !== "DELETED" ? (
          <Reactions
            name="Reacciones"
            url={`/api/comments/${node.id}/reaction`}
            summary={node}
            canReact={signedIn === true && node.status === "VISIBLE"}
            onChange={(summary) => {
              // También en el objeto del padre: es el que se usa al remontar la rama.
              Object.assign(initial, summary);
              setNode((n) => ({ ...n, ...summary }));
            }}
          />
        ) : null}
        <div className="flex flex-wrap items-center gap-x-1">
          {signedIn && node.status === "VISIBLE" ? (
            <Button
              size="sm"
              variant="ghost"
              className={itemAction}
              onPress={() => setReplying((open) => !open)}
            >
              Responder
            </Button>
          ) : null}
        {signedIn && !mine && node.status === "VISIBLE" ? (
          <ReportButton
            commentId={node.id}
            className={itemAction}
          />
        ) : null}
        {editable && !editing ? (
          <Button
            size="sm"
            variant="ghost"
            className={itemAction}
            onPress={() => setEditing(true)}
          >
            Editar
          </Button>
        ) : null}
        {moderator && node.status !== "DELETED" ? (
          <Button size="sm" variant="ghost" className={itemAction} onPress={toggleHidden}>
            {node.status === "HIDDEN" ? "Restaurar" : "Ocultar"}
          </Button>
        ) : null}
        {(mine || moderator) && node.status !== "DELETED" ? (
          <>
            <Button
              size="sm"
              variant="ghost"
              className={itemAction}
              onPress={() => setConfirming(true)}
            >
              Eliminar
            </Button>
            <AlertDialog.Backdrop isOpen={confirming} onOpenChange={setConfirming}>
              <AlertDialog.Container>
                <AlertDialog.Dialog className="sm:max-w-[400px]">
                  <AlertDialog.Header>
                    <AlertDialog.Heading>{mine ? "¿Eliminar tu Comentario?" : "¿Eliminar este Comentario?"}</AlertDialog.Heading>
                  </AlertDialog.Header>
                  <AlertDialog.Body>
                    <p>{mine ? "El texto se borra y no se puede recuperar." : "Deja de mostrarse y no se puede restaurar."}</p>
                  </AlertDialog.Body>
                  <AlertDialog.Footer>
                    <Button slot="close" variant="tertiary">
                      Cancelar
                    </Button>
                    <Button variant="danger" isPending={pending} onPress={remove}>
                      Eliminar
                    </Button>
                  </AlertDialog.Footer>
                </AlertDialog.Dialog>
              </AlertDialog.Container>
            </AlertDialog.Backdrop>
          </>
        ) : null}
        </div>
      </div>
    </article>
  );

  return (
    <>
      {article}
      {replying ? (
        <div className="ml-11 pb-2">
          <Composer
            url={`/api/comments/${node.id}/replies`}
            label="Tu Respuesta"
            onCreated={(reply) => {
              setReplying(false);
              // ponytail: con Respuestas más viejas sin cargar no se añade en local (saldría antes que ellas);
              // llega con «Ver N Respuestas». Un orden de inserción por fecha si hace falta mostrarla ya.
              if (allShown) setReplies((prev) => [...prev, reply]);
              setNode((n) => ({ ...n, replyCount: n.replyCount + 1 }));
            }}
          />
        </div>
      ) : null}
      {depth >= cut && node.replyCount > 0 ? (
        <Button
          size="sm"
          variant="ghost"
          className="ml-11 self-start text-muted focus-visible:status-focused"
          onPress={() => onContinue(Object.assign(initial, node))}
        >
          Continuar este hilo
        </Button>
      ) : (
        <>
          {replies.length > 0 ? (
            <ol className="ml-4 border-l border-separator pl-3 sm:ml-6">
              {replies.map((reply) => (
                <li key={reply.id}>
                  <Item
                    node={reply}
                    depth={depth + 1}
                    cut={cut}
                    now={now}
                    me={me}
                    signedIn={signedIn}
                    onContinue={onContinue}
                    onStale={onStale}
                    onRemoved={(id, tombstone) => {
                      if (!tombstone) {
                        setReplies((prev) => prev.filter((n) => n.id !== id));
                        setNode((n) => ({ ...n, replyCount: Math.max(0, n.replyCount - 1) }));
                      }
                    }}
                  />
                </li>
              ))}
            </ol>
          ) : null}
          {!allShown ? (
            <Button
              size="sm"
              variant="ghost"
              className="ml-11 self-start text-muted focus-visible:status-focused"
              isPending={loading}
              onPress={more}
            >
              {`Ver ${hidden > 0 ? hidden : "más"} ${hidden === 1 ? "Respuesta" : "Respuestas"}`}
            </Button>
          ) : null}
        </>
      )}
    </>
  );
}

/** La Imagen adjunta (#82). Con spoiler va borrosa hasta pulsarla. */
function Attachment({ url, spoiler, alt }: { url: string; spoiler: boolean; alt: string }) {
  const [open, setOpen] = useState(!spoiler);
  // `img` a secas: el optimizador de Next cachearía una imagen que puede ocultarse.
  const image = <img src={url} alt={alt} loading="lazy" className={`max-h-96 max-w-full rounded-lg ${open ? "" : "blur-2xl"}`} />;
  return (
    <div className="self-start">
      {open ? (
        image
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Mostrar imagen con spoiler"
          className="relative block cursor-pointer rounded-lg outline-none focus-visible:status-focused"
        >
          {/* El recorte del difuminado va dentro: en el contenedor taparía el anillo de foco. */}
          <span className="block overflow-hidden rounded-lg">{image}</span>
          <span className="absolute inset-0 m-auto h-fit w-fit rounded-sm bg-default px-2 text-sm font-medium">Spoiler</span>
        </button>
      )}
    </div>
  );
}

/** Envuelve la selección en el marcador de spoiler y deja el cursor dentro. */
function wrapSpoiler(el: HTMLTextAreaElement | null, setBody: (body: string) => void) {
  if (!el) return;
  const { selectionStart: from, selectionEnd: to } = el;
  el.setRangeText(`>!${el.value.slice(from, to)}!<`, from, to);
  setBody(el.value);
  el.focus();
  el.setSelectionRange(from + 2, to + 2);
}

/** Editor en línea del propio Comentario (#75). */
function Editor({
  id,
  initial,
  onCancel,
  onSaved,
  onStale,
}: {
  id: string;
  initial: string;
  onCancel: () => void;
  onSaved: (saved: { body: string; editedAt: string; mentions: string[] }) => void;
  /** El Comentario ya no existe para quien edita: recarga el Hilo. */
  onStale: () => void;
}) {
  const [body, setBody] = useState(initial);
  const field = useRef<HTMLTextAreaElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    const res = await fetch(`/api/comments/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setPending(false);
    if (res?.ok && data) onSaved(data);
    else if (res?.status === 404) {
      toast.danger("Este Comentario ya no se puede editar.");
      onStale();
    }
    else if (res?.status === 401) setError("Tu sesión caducó. Vuelve a entrar para guardar.");
    else setError(ERRORS[data?.error] ?? "No se pudo guardar el cambio. Inténtalo de nuevo.");
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <MentionField
        ref={field}
        aria-label="Editar tu Comentario"
        rows={3}
        fullWidth
        autoFocus
        value={body}
        onValueChange={setBody}
      />
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" className="mr-auto" onPress={() => wrapSpoiler(field.current, setBody)}>
          Spoiler
        </Button>
        <Button type="button" variant="ghost" size="sm" onPress={onCancel}>
          Cancelar
        </Button>
        <Button type="submit" size="sm" isPending={pending} isDisabled={body.trim() === ""}>
          Guardar
        </Button>
      </div>
    </form>
  );
}

/** Se ofrece una sola vez, tras el primer Comentario (#83). Toast: sobrevive al editor que se cierra. */
function offerCommentPush() {
  const key = toast("¿Te avisamos con un push cuando te respondan o te mencionen?", {
    timeout: 0,
    actionProps: {
      children: "Activar",
      onPress: async () => {
        toast.close(key);
        const result = await enableCommentPush();
        if (result.kind === "subscribed") toast.success("Recibirás un push de tus Respuestas y Menciones.");
        else toast.danger(pushMessage(result, true));
      },
    },
  });
}

function Composer({
  url,
  label = "Tu Comentario",
  onCreated,
}: {
  url: string;
  label?: string;
  onCreated: (node: CommentNode) => void;
}) {
  const [body, setBody] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const [askUsername, setAskUsername] = useState(false);

  const spoiler = () => wrapSpoiler(field.current, setBody);
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [blurred, setBlurred] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    // Con imagen va como multipart; el navegador pone el `Content-Type` con su separador.
    let init: RequestInit = { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }) };
    if (file) {
      const form = new FormData();
      form.set("body", body);
      form.set("image", file);
      form.set("spoiler", String(blurred));
      init = { body: form };
    }
    const res = await fetch(url, { method: "POST", ...init }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setPending(false);
    if (res?.status === 201) {
      setBody("");
      setFile(null);
      setBlurred(false);
      onCreated(data as CommentNode);
      if (data.offerPush) offerCommentPush();
    } else if (res?.status === 429) {
      const wait = Number(res.headers.get("Retry-After")) || 60;
      const when = wait < 60 ? `${wait} s` : wait < 3600 ? `${Math.ceil(wait / 60)} min` : `${Math.ceil(wait / 3600)} h`;
      // El 429 no dice cuál de los dos topes saltó: con imagen se nombran ambos.
      setError(
        file
          ? `Has publicado demasiado seguido o ya subiste las 10 imágenes del día. Podrás publicar de nuevo en ${when}.`
          : `Has publicado demasiado seguido. Podrás publicar de nuevo en ${when}.`,
      );
    } else if (res?.status === 401) {
      setError("Tu sesión caducó. Vuelve a entrar para publicar.");
    } else if (data?.error === "USERNAME_REQUIRED") {
      // El borrador se queda: tras elegirlo basta con publicar.
      setAskUsername(true);
    } else {
      setError(ERRORS[data?.error] ?? "No se pudo publicar el Comentario. Inténtalo de nuevo.");
    }
  }

  return (
    <>
      {/* Fuera del <form>: los eventos de React cruzan el portal y su submit publicaría. */}
      <UsernameDialog isOpen={askUsername} onOpenChange={setAskUsername} />
      <form onSubmit={submit} className="flex flex-col gap-2">
        <MentionField
          ref={field}
          aria-label={label}
          placeholder={label === "Tu Respuesta" ? "Escribe una Respuesta" : "Escribe un Comentario"}
          rows={3}
          fullWidth
          value={body}
          onValueChange={setBody}
        />
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={picker}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Adjuntar imagen"
            className="hidden"
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setError("");
              // Vacío: tras «Quitar» se puede volver a elegir el mismo archivo.
              event.target.value = "";
            }}
          />
          <Button type="button" variant="secondary" size="sm" onPress={() => picker.current?.click()}>
            {file ? "Cambiar imagen" : "Adjuntar imagen"}
          </Button>
          {file ? (
            <>
              <span className="min-w-0 truncate text-sm text-muted">{file.name}</span>
              <Checkbox isSelected={blurred} onChange={setBlurred}>
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  Spoiler
                </Checkbox.Content>
              </Checkbox>
              <Button type="button" variant="ghost" size="sm" onPress={() => {
                  setFile(null);
                  setBlurred(false);
                }}>
                Quitar
              </Button>
            </>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <div className="flex items-center justify-between gap-2">
          <Button type="button" variant="ghost" size="sm" className="focus-visible:status-focused" onPress={spoiler}>
            Spoiler
          </Button>
          <Button type="submit" size="sm" isPending={pending} isDisabled={body.trim() === ""}>
            Publicar
          </Button>
        </div>
      </form>
    </>
  );
}

/**
 * El Hilo de una Serie o de un Capítulo (#70): el mismo componente en los dos
 * sitios. `url` es su endpoint; `next`, a dónde volver tras Entrar. Quien lo
 * monta le da `key={url}` para que un Hilo no herede el estado de otro.
 */
export function CommentThread({ url, next }: { url: string; next: string }) {
  const [sort, setSort] = useState<Sort>("new");
  const [items, setItems] = useState<CommentNode[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const [moderator, setModerator] = useState(false);
  /** Rama abierta como hilo propio con «continuar este hilo»; null = el Hilo completo. */
  const [root, setRoot] = useState<CommentNode | null>(null);
  const cut = useCut();
  /** Solo vale la última petición: cambiar de orden deja obsoletas las anteriores. */
  const request = useRef(0);

  const load = useCallback(
    async (from: string | null) => {
      const turn = ++request.current;
      setState("loading");
      const query = new URLSearchParams({ sort, ...(from ? { cursor: from } : {}) });
      const res = await fetch(`${url}?${query}`).catch(() => null);
      const data = res?.ok ? await res.json().catch(() => null) : null;
      if (turn !== request.current) return;
      if (!data) return setState("error");
      setItems((prev) => {
        if (!from) return data.items;
        const seen = new Set(prev.map((n) => n.id));
        return [...prev, ...(data.items as CommentNode[]).filter((n) => !seen.has(n.id))];
      });
      setCursor(data.nextCursor);
      setState("ready");
    },
    [url, sort],
  );

  useEffect(() => {
    // La rama abierta aparte es del Hilo anterior: conservarla mostraría Reacciones viejas al volver.
    setRoot(null);
    setItems([]);
    setCursor(null);
    void load(null);
  }, [load]);

  useEffect(() => {
    void authClient
      .getSession()
      // Si no se puede saber (sin conexión) no se ofrece ni el editor ni Entrar.
      .then(({ data, error }) => {
        setSignedIn(error ? null : Boolean(data));
        setMe(data?.user.username ?? null);
        setModerator((data?.user as { role?: string } | undefined)?.role === "MODERATOR");
      })
      .catch(() => setSignedIn(null));
  }, []);

  /** Permalink `#comentario-<id>` (#77): se abre como raíz, esté donde esté en el árbol. */
  const [target, setTarget] = useState<string | null>(null);
  useEffect(() => {
    async function open() {
      const id = /^#comentario-([\w-]+)$/.exec(window.location.hash)?.[1];
      if (!id) return;
      const res = await fetch(`/api/comments/${id}`).catch(() => null);
      const data = res?.ok ? await res.json().catch(() => null) : null;
      if (data?.thread !== url) return;
      setRoot(data.node);
      setTarget(id);
    }
    void open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [url]);
  useEffect(() => {
    if (target) document.getElementById(`comentario-${target}`)?.scrollIntoView();
  }, [target]);

  const now = Date.now();

  return (
    <IsModerator value={moderator}>
    <ParticipantsUrl value={url.replace(/comments$/, "participants")}>
    <section aria-labelledby="comentarios-title" className="flex w-full max-w-2xl flex-col gap-4">
      <ThreadReactions url={url.replace(/comments$/, "reactions")} canReact={signedIn === true} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="comentarios-title" className="text-xl font-semibold tracking-tight">
          Comentarios
        </h2>
        <ToggleButtonGroup
          aria-label="Orden de los Comentarios"
          size="sm"
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={[sort]}
          onSelectionChange={(keys) => setSort([...keys][0] as Sort)}
        >
          <ToggleButton id="new" className={segment}>
            Recientes
          </ToggleButton>
          <ToggleButton id="best" className={segment}>
            Mejores
          </ToggleButton>
        </ToggleButtonGroup>
      </div>

      {signedIn ? (
        <Composer
          url={url}
          onCreated={(node) => {
            // Con «Mejores» un Comentario nuevo (0 Reacciones) no va el primero: se recarga el orden.
            if (sort === "best") void load(null);
            else setItems((prev) => [node, ...prev]);
          }}
        />
      ) : signedIn === false ? (
        <p className="text-sm text-muted">
          <NextLink href={`/entrar?next=${next}`} className="font-medium text-foreground underline underline-offset-4">
            Entrar
          </NextLink>{" "}
          para escribir un Comentario.
        </p>
      ) : null}

      {root ? (
        <div className="flex flex-col">
          <Button size="sm" variant="ghost" className="self-start text-muted" onPress={() => {
              // Sin quitar el hash, volver a pulsar la misma Notificación no lo reabriría (#77).
              window.history.replaceState(null, "", window.location.pathname + window.location.search);
              setTarget(null);
              setRoot(null);
            }}>
            Volver al Hilo completo
          </Button>
          <Item
            key={root.id}
            node={root}
            depth={1}
            cut={cut}
            now={now}
            me={me}
            signedIn={signedIn}
            autoOpen
            onContinue={setRoot}
            onStale={() => void load(null)}
            onRemoved={(_id, tombstone) => {
              if (!tombstone) {
                setRoot(null);
                void load(null);
              }
            }}
          />
        </div>
      ) : items.length > 0 ? (
        <ol className="divide-y divide-separator">
          {items.map((node) => (
            <li key={node.id}>
              <Item
                node={node}
                depth={1}
                cut={cut}
                now={now}
                me={me}
                signedIn={signedIn}
                onContinue={setRoot}
                onStale={() => void load(null)}
                onRemoved={(id, tombstone) => {
                  // Sin Respuestas el nodo desaparece; con ellas queda la lápida dentro del Item.
                  if (!tombstone) setItems((prev) => prev.filter((n) => n.id !== id));
                }}
              />
            </li>
          ))}
        </ol>
      ) : state === "ready" ? (
        <p className="text-sm text-muted">Aún no hay Comentarios. El primero puede ser el tuyo.</p>
      ) : null}

      {state === "loading" ? (
        <div role="status" aria-label="Cargando Comentarios" className="flex justify-center py-4">
          <Spinner />
        </div>
      ) : state === "error" ? (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-muted">
            No se pudieron cargar los Comentarios.
          </p>
          <Button variant="secondary" size="sm" onPress={() => load(cursor)}>
            Reintentar
          </Button>
        </div>
      ) : cursor ? (
        <Button variant="secondary" className="self-center" onPress={() => load(cursor)}>
          Ver más Comentarios
        </Button>
      ) : null}
    </section>
    </ParticipantsUrl>
    </IsModerator>
  );
}
