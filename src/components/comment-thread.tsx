"use client";

import {
  AlertDialog,
  Avatar,
  Button,
  Chip,
  Dropdown,
  Label,
  Skeleton,
  Spinner,
  ToggleButton,
  ToggleButtonGroup,
  toast,
} from "@heroui/react";
import NextLink from "next/link";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { Attachment, CommentBody } from "@/components/comment-body";
import { type Attached, CommentEditor, ThreadContext } from "@/components/comment-editor";
import { CommentReactions, ThreadReactions } from "@/components/comment-reactions";
import { ReportDialog } from "@/components/report-dialog";
import { UsernameDialog } from "@/components/username-dialog";
import { authClient } from "@/lib/auth-client";
import { EDIT_WINDOW_MS, NEW_ACCOUNT_MS } from "@/lib/comment-edit";
import { timeAgo } from "@/lib/format";
import type { ReactionSummary } from "@/lib/reactions";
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
  image: { url: string; spoiler: boolean; width?: number; height?: number } | null;
  /** Recién publicado en esta página: entra animado y deja un rastro. */
  fresh?: boolean;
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
  LINKS_TOO_NEW: "Podrás poner enlaces cuando tu cuenta cumpla 24 h.",
  ACCOUNT_TOO_NEW: "Podrás adjuntar imágenes cuando tu cuenta cumpla 24 h.",
  IMAGE_TOO_LARGE: "La imagen pasa de 5 MB. Elige una más ligera.",
  INVALID_IMAGE: "Solo se admite una imagen JPEG, PNG o WebP sin animación.",
  EDIT_WINDOW_CLOSED: "Pasaron los 15 minutos para editar este Comentario.",
};

const fullDate = new Intl.DateTimeFormat("es", { dateStyle: "long", timeStyle: "short" });

const loginTo = (next: string, hash: string) => `/entrar?next=${encodeURIComponent(next + hash)}`;

const segment = "relative after:absolute after:-inset-y-1 after:inset-x-0 after:content-[''] data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground";
/** Acciones de texto de un Hilo: 32 px a la vista y 44 px para el dedo. */
const itemAction = "relative px-2 text-muted after:absolute after:-inset-y-1.5 after:inset-x-0 after:content-[''] focus-visible:status-focused";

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
  /** Lo que se responde desde aquí: va al final, haya o no Respuestas sin cargar por medio. */
  const [added, setAdded] = useState<CommentNode[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  // Con vista previa, el resto se pide al abrir: se parte de la página 1 ya vista.
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [replying, setReplying] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [folded, setFolded] = useState(false);
  const [pending, setPending] = useState(false);
  const { moderator, next, announce } = useContext(ThreadContext);
  const row = useRef<HTMLElement>(null);
  const replyButton = useRef<HTMLButtonElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const foldButton = useRef<HTMLButtonElement>(null);
  const unfoldButton = useRef<HTMLButtonElement>(null);
  /** Lo escrito en «Responder» sobrevive a cerrarlo. */
  const draft = useRef("");
  const mine = me !== null && node.author?.username === me;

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
    if (autoOpen && replies.length < node.replyCount) void more();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const own = added.filter((reply) => !replies.some((n) => n.id === reply.id));
  const allShown = loaded ? cursor === null : replies.length + own.length >= node.replyCount;
  const hidden = Math.max(0, node.replyCount - replies.length - own.length);

  // Lo recién publicado se ve, aunque la rama sea larga. Solo la primera vez.
  const [fresh] = useState(initial.fresh);
  useEffect(() => {
    if (!initial.fresh) return;
    initial.fresh = false;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.current?.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" });
  }, [initial]);

  /** Cierra algo y deja el foco en el botón que lo abrió, no al principio de la página. */
  function close(change: () => void, button: { current: HTMLButtonElement | null }) {
    flushSync(change);
    button.current?.focus({ preventScroll: true });
  }

  function fold(next: boolean) {
    close(() => setFolded(next), next ? unfoldButton : foldButton);
    // Plegada desde la mitad, la rama desaparece por arriba: se vuelve a quien la abrió.
    if (next && row.current!.getBoundingClientRect().top < 0) row.current!.scrollIntoView();
  }

  async function remove() {
    setPending(true);
    const res = await fetch(`/api/comments/${node.id}`, { method: "DELETE" }).catch(() => null);
    setPending(false);
    if (res?.status === 204) {
      setConfirming(false);
      if (node.replyCount > 0) setNode((n) => ({ ...n, status: "DELETED", body: "" }));
      announce("Comentario eliminado");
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
  const deleted = node.status === "DELETED";
  const actions = deleted
    ? []
    : [
        ...(editable ? [{ id: "edit", label: "Editar", run: () => setEditing(true) }] : []),
        ...(signedIn && !mine && node.status === "VISIBLE" ? [{ id: "report", label: "Reportar", run: () => setReporting(true) }] : []),
        ...(moderator ? [{ id: "hide", label: node.status === "HIDDEN" ? "Restaurar" : "Ocultar", run: () => void toggleHidden() }] : []),
        ...(mine || moderator ? [{ id: "delete", label: "Eliminar", run: () => setConfirming(true) }] : []),
      ];
  const cutHere = depth >= cut;
  const branch = node.replyCount > 0 || replies.length > 0;
  const child = (reply: CommentNode) => (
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
          if (tombstone) return;
          setReplies((prev) => prev.filter((n) => n.id !== id));
          setAdded((prev) => prev.filter((n) => n.id !== id));
          setNode((n) => ({ ...n, replyCount: Math.max(0, n.replyCount - 1) }));
        }}
      />
    </li>
  );

  return (
    <div className="comment" data-nested={depth > 1 || undefined} data-new={fresh || undefined}>
      <article ref={row} id={`comentario-${node.id}`} className="comment-row scroll-mt-20 scroll-mb-6">
        <div className="flex flex-col items-center">
          <Avatar size="sm" aria-hidden="true" className="comment-avatar">
            {node.author?.image ? <Avatar.Image alt="" src={node.author.image} referrerPolicy="no-referrer" /> : null}
            <Avatar.Fallback>{(node.author?.username ?? "?").charAt(0).toUpperCase()}</Avatar.Fallback>
          </Avatar>
          {branch ? <span aria-hidden="true" className="w-px flex-1 bg-(--thread-line)" /> : null}
        </div>
        <div className="@container flex min-w-0 flex-col pb-3">
          <p className="flex min-h-(--avatar) flex-wrap items-center gap-x-2 text-sm">
            <span className="font-semibold break-all">{name}</span>
            {node.author?.isModerator ? <Chip size="sm">MOD</Chip> : null}
            <time dateTime={node.createdAt} title={fullDate.format(new Date(node.createdAt))} className="text-xs text-muted">
              {timeAgo(new Date(node.createdAt), now)}
            </time>
            {node.editedAt && !deleted ? <span className="text-xs text-muted">editado</span> : null}
            {node.status === "HIDDEN" ? <span className="text-xs text-muted">Oculto por moderación</span> : null}
          </p>
          {deleted ? (
            <p className="text-sm text-muted">Comentario eliminado</p>
          ) : editing ? (
            <Editor
              id={node.id}
              initial={node.body}
              onCancel={() => close(() => setEditing(false), menuButton)}
              onStale={() => {
                setEditing(false);
                onStale();
              }}
              onSaved={(saved) => {
                // También en el objeto del padre, como las Reacciones.
                Object.assign(initial, saved);
                close(() => {
                  setNode((n) => ({ ...n, ...saved }));
                  setEditing(false);
                }, menuButton);
                announce("Cambios guardados");
              }}
            />
          ) : (
            <CommentBody text={node.body} mentions={node.mentions} />
          )}
          {node.image && !deleted ? <Attachment {...node.image} alt={`Imagen adjunta de ${name}`} /> : null}
          {deleted || editing ? null : (
            <div className="mt-1 -ml-2 flex min-h-8 flex-wrap items-center gap-x-1 gap-y-2">
              <CommentReactions
                url={`/api/comments/${node.id}/reaction`}
                summary={node}
                canReact={node.status === "VISIBLE"}
                signedIn={signedIn}
                login={loginTo(next, `#comentario-${node.id}`)}
                onChange={(summary) => {
                  // También en el objeto del padre: es el que se usa al remontar la rama.
                  Object.assign(initial, summary);
                  setNode((n) => ({ ...n, ...summary }));
                }}
              />
              <div className="flex items-center gap-1">
                {signedIn && node.status === "VISIBLE" ? (
                  <Button ref={replyButton} size="sm" variant="ghost" className={itemAction} aria-expanded={replying} onPress={() => setReplying((open) => !open)}>
                    Responder
                  </Button>
                ) : null}
                {actions.length > 0 ? (
                  <Dropdown>
                    <Button ref={menuButton} isIconOnly size="sm" variant="ghost" aria-label={`Más acciones del Comentario de ${name}`} className={`${itemAction} px-0`}>
                      <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor">
                        <circle cx="3" cy="8" r="1.25" />
                        <circle cx="8" cy="8" r="1.25" />
                        <circle cx="13" cy="8" r="1.25" />
                      </svg>
                    </Button>
                    <Dropdown.Popover placement="bottom start">
                      <Dropdown.Menu onAction={(key) => actions.find((action) => action.id === key)?.run()}>
                        {actions.map(({ id, label }) => (
                          <Dropdown.Item key={id} id={id} textValue={label} variant={id === "delete" ? "danger" : "default"}>
                            <Label>{label}</Label>
                          </Dropdown.Item>
                        ))}
                      </Dropdown.Menu>
                    </Dropdown.Popover>
                  </Dropdown>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </article>

      <ReportDialog commentId={node.id} isOpen={reporting} onOpenChange={setReporting} />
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

      {replying ? (
        <div className={`comment-branch pb-3 ${branch ? "comment-through" : ""}`}>
          <Composer
            url={`/api/comments/${node.id}/replies`}
            label="Tu Respuesta"
            draft={draft}
            onCancel={() => close(() => setReplying(false), replyButton)}
            onCreated={(reply) => {
              close(() => {
                setReplying(false);
                setFolded(false);
                setAdded((prev) => [...prev, reply]);
                setNode((n) => ({ ...n, replyCount: n.replyCount + 1 }));
              }, replyButton);
              announce("Respuesta publicada");
            }}
          />
        </div>
      ) : null}

      {branch && (cutHere || folded) ? (
        <ol className="comment-branch">
          {/* En el corte solo asoma lo que uno acaba de responder. */}
          {cutHere ? own.map(child) : null}
          <li>
            <Button
              ref={unfoldButton}
              size="sm"
              variant="ghost"
              className={itemAction}
              onPress={() => (cutHere ? onContinue(Object.assign(initial, node)) : fold(false))}
            >
              {cutHere ? "Continuar este hilo" : `Mostrar ${node.replyCount} ${node.replyCount === 1 ? "Respuesta" : "Respuestas"}`}
            </Button>
          </li>
        </ol>
      ) : null}
      {branch && !cutHere ? (
        <>
          {folded ? null : (
            <button ref={foldButton} type="button" className="comment-fold" aria-label={`Plegar las Respuestas a ${name}`} onClick={() => fold(true)} />
          )}
          {/* Plegada, sigue montada: al abrirla está todo como se dejó (Respuestas cargadas, borradores, spoilers). */}
          <ol className="comment-branch" hidden={folded}>
            {replies.map(child)}
            {!allShown ? (
              <li>
                <Button size="sm" variant="ghost" className={itemAction} isPending={loading} onPress={more}>
                  {`Ver ${hidden > 0 ? hidden : "más"} ${hidden === 1 ? "Respuesta" : "Respuestas"}${hidden > 0 && replies.length > 0 ? " más" : ""}`}
                </Button>
              </li>
            ) : null}
            {own.map(child)}
          </ol>
        </>
      ) : null}
    </div>
  );
}

/** Mientras llega la primera página: la silueta de tres Comentarios. */
function Loading() {
  return (
    <div role="status" aria-label="Cargando Comentarios" className="flex flex-col gap-6">
      {["w-4/5", "w-3/5", "w-11/12"].map((width) => (
        <div key={width} className="flex gap-3">
          <Skeleton className="size-8 shrink-0 rounded-3xl" />
          <div className="flex flex-1 flex-col gap-2.5 pt-2">
            <Skeleton className="h-3 w-32" />
            <Skeleton className={`h-3 ${width}`} />
          </div>
        </div>
      ))}
    </div>
  );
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
  async function save(body: string) {
    const res = await fetch(`/api/comments/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (res?.ok && data) {
      onSaved(data);
      return null;
    }
    if (res?.status === 404) {
      toast.danger("Este Comentario ya no se puede editar.");
      onStale();
      return null;
    }
    if (res?.status === 401) return "Tu sesión caducó. Vuelve a entrar para guardar.";
    return ERRORS[data?.error] ?? "No se pudo guardar el cambio. Inténtalo de nuevo.";
  }
  return (
    <CommentEditor label="Editar tu Comentario" placeholder="Escribe un Comentario" send="Guardar" initial={initial} autoFocus onCancel={onCancel} onSend={save} />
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
  draft,
  onCancel,
  onCreated,
}: {
  url: string;
  label?: string;
  draft?: { current: string };
  onCancel?: () => void;
  onCreated: (node: CommentNode) => void;
}) {
  const [askUsername, setAskUsername] = useState(false);
  const reply = label === "Tu Respuesta";

  async function publish(body: string, image: Attached | null) {
    // Con imagen va como multipart; el navegador pone el `Content-Type` con su separador.
    let init: RequestInit = { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }) };
    if (image) {
      const form = new FormData();
      form.set("body", body);
      form.set("image", image.file);
      form.set("spoiler", String(image.spoiler));
      init = { body: form };
    }
    const res = await fetch(url, { method: "POST", ...init }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (res?.status === 201) {
      if (draft) draft.current = "";
      onCreated({ ...(data as CommentNode), fresh: true });
      if (data.offerPush) offerCommentPush();
      return null;
    }
    if (res?.status === 429) {
      const wait = Number(res.headers.get("Retry-After")) || 60;
      const when = wait < 60 ? `${wait} s` : wait < 3600 ? `${Math.ceil(wait / 60)} min` : `${Math.ceil(wait / 3600)} h`;
      // El 429 no dice cuál de los dos topes saltó: con imagen se nombran ambos.
      return image
        ? `Has publicado demasiado seguido o ya subiste las 10 imágenes del día. Podrás publicar de nuevo en ${when}.`
        : `Has publicado demasiado seguido. Podrás publicar de nuevo en ${when}.`;
    }
    if (res?.status === 401) return "Tu sesión caducó. Vuelve a entrar para publicar.";
    if (data?.error === "USERNAME_REQUIRED") {
      // El borrador se queda: tras elegirlo basta con publicar.
      setAskUsername(true);
      return "";
    }
    return ERRORS[data?.error] ?? "No se pudo publicar el Comentario. Inténtalo de nuevo.";
  }

  return (
    <>
      {/* Fuera del <form>: los eventos de React cruzan el portal y su submit publicaría. */}
      <UsernameDialog isOpen={askUsername} onOpenChange={setAskUsername} />
      <CommentEditor
        label={label}
        placeholder={reply ? "Escribe una Respuesta" : "Escribe un Comentario"}
        send="Publicar"
        withImage
        autoFocus={reply}
        initial={draft?.current}
        onDraft={(body) => {
          if (draft) draft.current = body;
        }}
        onCancel={onCancel}
        onSend={publish}
      />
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
  /** null: no se puede saber (sin conexión). undefined: aún se está preguntando. */
  const [session, setSignedIn] = useState<boolean | null>();
  const signedIn = session ?? null;
  const [me, setMe] = useState<string | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [moderator, setModerator] = useState(false);
  const [canLink, setCanLink] = useState(false);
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
        setAvatar(data?.user.image ?? null);
        setModerator((data?.user as { role?: string } | undefined)?.role === "MODERATOR");
        setCanLink(data ? Date.now() - new Date(data.user.createdAt).getTime() >= NEW_ACCOUNT_MS : false);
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

  // Vuelta de Entrar desde la barra de Hilo. Con los Comentarios ya puestos: antes la página es corta y no baja del todo.
  const section = useRef<HTMLElement>(null);
  const arrived = useRef(false);
  useEffect(() => {
    if (state !== "ready" || arrived.current) return;
    arrived.current = true;
    if (window.location.hash === "#comentarios") section.current?.scrollIntoView();
  }, [state]);

  function leaveRoot() {
    // Sin quitar el hash, volver a pulsar la misma Notificación no lo reabriría (#77).
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    setTarget(null);
    setRoot(null);
  }

  const now = Date.now();
  const [said, setSaid] = useState("");
  // El espacio cambia el texto: dos avisos iguales seguidos se leen los dos.
  const announce = useCallback((text: string) => setSaid((last) => (last === text ? `${text} ` : text)), []);
  const context = useMemo(
    () => ({ moderator, canLink, next, participants: url.replace(/comments$/, "participants"), announce }),
    [moderator, canLink, next, url, announce],
  );
  const subject = url.startsWith("/api/chapters/") ? "el Capítulo" : "la Serie";

  return (
    <ThreadContext value={context}>
    <section ref={section} id="comentarios" aria-labelledby="comentarios-title" className="flex w-full max-w-2xl scroll-mt-20 flex-col gap-4">
      <ThreadReactions url={url.replace(/comments$/, "reactions")} subject={subject} signedIn={signedIn} login={loginTo(next, "#comentarios")} />
      <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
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

      {/* Sin `role=status`: el único de la página de Serie es el de Seguir. */}
      <p aria-live="polite" className="sr-only">
        {said}
      </p>
      {session === undefined ? (
        <Skeleton className="h-12 rounded-lg sm:ml-11" />
      ) : signedIn ? (
        <div className="flex gap-3">
          <Avatar size="sm" aria-hidden="true" className="mt-2 hidden size-8 sm:flex">
            {avatar ? <Avatar.Image alt="" src={avatar} referrerPolicy="no-referrer" /> : null}
            <Avatar.Fallback>{(me ?? "?").charAt(0).toUpperCase()}</Avatar.Fallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <Composer
              url={url}
              onCreated={(node) => {
                // También con «Mejores»: quien publica lo busca aquí, no donde le toque sin Reacciones.
                setItems((prev) => [node, ...prev]);
                // Y con una rama abierta aparte: el Comentario nuevo está en el Hilo completo.
                if (root) leaveRoot();
                announce("Comentario publicado");
              }}
            />
          </div>
        </div>
      ) : signedIn === false ? (
        // La misma caja, que lleva a Entrar y vuelve aquí.
        <NextLink
          href={loginTo(next, "#comentarios")}
          aria-label="Entrar para escribir un Comentario"
          className="group flex h-12 items-center justify-between gap-3 rounded-lg border border-(--field-border) bg-field pr-1.5 pl-3 shadow-field outline-none focus-visible:status-focused"
        >
          <span className="truncate text-field-placeholder">Escribe un Comentario</span>
          <span aria-hidden="true" className="button button--sm button--primary group-active:scale-[0.97]">
            Entrar
          </span>
        </NextLink>
      ) : null}

      {root ? (
        <div className="flex flex-col">
          <Button size="sm" variant="ghost" className={`${itemAction} mb-3 -ml-2 self-start`} onPress={leaveRoot}>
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
        <ol className="flex flex-col gap-4 pt-2">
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
        <div className="flex flex-col gap-1 rounded-lg border border-dashed border-border px-4 py-5">
          <p className="font-semibold">Aún no hay Comentarios</p>
          <CommentBody text="El primero puede ser el tuyo. Si destripas algo, tápalo: >!así nadie lo lee sin querer!<" />
        </div>
      ) : null}

      {state === "loading" && items.length === 0 && !root ? (
        <Loading />
      ) : state === "loading" ? (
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
        <Button variant="secondary" className="relative self-center after:absolute after:-inset-y-1 after:inset-x-0 after:content-['']" onPress={() => load(cursor)}>
          Ver más Comentarios
        </Button>
      ) : null}
    </section>
    </ThreadContext>
  );
}
