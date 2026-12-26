"use client";

import { AlertDialog, Button, Chip, Input, Label, Spinner, TextField, toast } from "@heroui/react";
import NextLink from "next/link";
import { useCallback, useEffect, useState } from "react";

import { CommentBody } from "@/components/comment-body";
import type { CommentReportReason, CommentStatus } from "@/generated/prisma/enums";

interface QueuedComment {
  id: string;
  authorId: string | null;
  body: string;
  status: CommentStatus;
  author: { username: string | null; blocked: boolean } | null;
}

interface Report {
  id: string;
  reason: CommentReportReason;
  note: string | null;
  reporter: string | null;
  reportCount: number;
  serie: string;
  url: string;
  comment: QueuedComment;
  parents: QueuedComment[];
}

const REASONS: Record<CommentReportReason, string> = { SPAM: "Spam", ABUSE: "Abuso", OTHER: "Otro motivo" };
const STATUS: Partial<Record<CommentStatus, string>> = { HIDDEN: "Oculto", DELETED: "Eliminado" };

const name = (username: string | null | undefined) => (username ? `@${username}` : "Usuario eliminado");

function Quote({ comment }: { comment: QueuedComment }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold break-all">
        {name(comment.author?.username)}
        {STATUS[comment.status] ? <Chip size="sm">{STATUS[comment.status]}</Chip> : null}
      </p>
      {comment.status === "DELETED" ? <p className="text-sm">Comentario eliminado</p> : <CommentBody text={comment.body} uncovered />}
    </div>
  );
}

/**
 * Cola de Reportes abiertos (#80).
 * ponytail: «Desbloquear» solo se ofrece sobre un Reporte abierto de esa cuenta; una lista de
 * cuentas bloqueadas si hace falta desbloquear después de vaciar la cola.
 */
export function ModerationQueue() {
  const [items, setItems] = useState<Report[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  const load = useCallback(async (from: string | null) => {
    setState("loading");
    const res = await fetch(`/api/moderation/reports${from ? `?cursor=${from}` : ""}`).catch(() => null);
    const data = res?.ok ? await res.json().catch(() => null) : null;
    if (!data) return setState("error");
    setItems((prev) => (from ? [...prev, ...data.items] : data.items));
    setCursor(data.nextCursor);
    setState("ready");
  }, []);

  useEffect(() => void load(null), [load]);

  /** Ejecuta una acción y vuelve a pedir la cola: el servidor es quien sabe cómo quedó. */
  async function act(url: string, method: string, body?: object) {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    }).catch(() => null);
    if (!res?.ok) toast.danger("No se pudo completar la acción. Inténtalo de nuevo.");
    await load(null);
  }

  return (
    <>
      {items.length > 0 ? (
        <ol className="mt-4 divide-y divide-separator">
          {items.map((report) => {
            const { comment } = report;
            const moderate = (action: string) => act(`/api/comments/${comment.id}/moderation`, "PATCH", { action });
            const close = (status: string) => act(`/api/moderation/reports/${report.id}`, "PATCH", { status });
            const block = `/api/moderation/users/${comment.authorId}/comments-block`;
            return (
              <li key={report.id} className="flex flex-col gap-3 py-5">
                <p className="text-sm text-muted">
                  {REASONS[report.reason]} · reporta {name(report.reporter)} · {report.reportCount}{" "}
                  {report.reportCount === 1 ? "Reporte abierto" : "Reportes abiertos"} ·{" "}
                  <NextLink href={report.url} className="underline underline-offset-4">
                    {report.serie}
                  </NextLink>
                </p>
                {report.note ? <p className="text-sm break-words text-muted">Nota: {report.note}</p> : null}
                {report.parents.length > 0 ? (
                  <div className="flex flex-col gap-2 border-l border-separator pl-3 text-muted">
                    {report.parents.map((parent) => (
                      <Quote key={parent.id} comment={parent} />
                    ))}
                  </div>
                ) : null}
                <Quote comment={comment} />
                <div className="flex flex-wrap gap-2">
                  {comment.status !== "DELETED" ? (
                    <>
                      <Button size="sm" variant="secondary" onPress={() => moderate(comment.status === "HIDDEN" ? "restore" : "hide")}>
                        {comment.status === "HIDDEN" ? "Restaurar" : "Ocultar"}
                      </Button>
                      <Confirm
                        label="Eliminar"
                        heading="¿Eliminar este Comentario?"
                        onConfirm={() => moderate("delete")}
                      />
                    </>
                  ) : null}
                  {comment.authorId ? (
                    comment.author?.blocked ? (
                      <Button size="sm" variant="secondary" onPress={() => act(block, "DELETE")}>
                        Desbloquear cuenta
                      </Button>
                    ) : (
                      <Confirm
                        label="Bloquear cuenta"
                        heading={`¿Bloquear los comentarios de ${name(comment.author?.username)}?`}
                        confirm="Bloquear"
                        field="Motivo del bloqueo"
                        onConfirm={(reason) => act(block, "POST", { reason })}
                      />
                    )
                  ) : null}
                  <Button size="sm" variant="ghost" onPress={() => close("resolved")}>
                    Resolver
                  </Button>
                  <Button size="sm" variant="ghost" onPress={() => close("dismissed")}>
                    Descartar
                  </Button>
                </div>
              </li>
            );
          })}
        </ol>
      ) : state === "ready" ? (
        <p className="mt-4 text-sm text-muted">No hay Reportes abiertos.</p>
      ) : null}
      {state === "loading" ? (
        <div role="status" aria-label="Cargando Reportes" className="flex justify-center py-4">
          <Spinner />
        </div>
      ) : state === "error" ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-muted">
            No se pudo cargar la cola.
          </p>
          <Button size="sm" variant="secondary" onPress={() => load(null)}>
            Reintentar
          </Button>
        </div>
      ) : cursor ? (
        <Button variant="secondary" onPress={() => load(cursor)}>
          Ver más Reportes
        </Button>
      ) : null}
    </>
  );
}

/** Acción destructiva con confirmación; con `field` pide además un texto obligatorio. */
function Confirm({
  label,
  heading,
  confirm = label,
  field,
  onConfirm,
}: {
  label: string;
  heading: string;
  confirm?: string;
  field?: string;
  onConfirm: (value: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  return (
    <>
      <Button size="sm" variant="secondary" onPress={() => setOpen(true)}>
        {label}
      </Button>
      <AlertDialog.Backdrop isOpen={open} onOpenChange={setOpen}>
        <AlertDialog.Container>
          <AlertDialog.Dialog className="sm:max-w-[400px]">
            <AlertDialog.Header>
              <AlertDialog.Heading>{heading}</AlertDialog.Heading>
            </AlertDialog.Header>
            {field ? (
              <AlertDialog.Body className="p-1">
                <TextField fullWidth value={value} onChange={setValue} maxLength={500}>
                  <Label>{field}</Label>
                  <Input variant="secondary" />
                </TextField>
              </AlertDialog.Body>
            ) : null}
            <AlertDialog.Footer>
              <Button slot="close" variant="tertiary">
                Cancelar
              </Button>
              <Button
                variant="danger"
                isDisabled={field !== undefined && value.trim() === ""}
                onPress={() => {
                  setOpen(false);
                  void onConfirm(value);
                }}
              >
                {confirm}
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </>
  );
}
