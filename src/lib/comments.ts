import { NextResponse } from "next/server";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/session";

/** Un Hilo: el de la Serie (`chapterId` null) o el de un Capítulo (docs/specs/comments.md). */
export type ThreadRef = { seriesId: string; chapterId: string | null };

type Viewer = { id: string; role?: string | null } | null;

/**
 * Visibilidad de un Comentario para quien consulta: lo oculto solo lo ven su
 * autor y los Moderadores; lo eliminado queda como lápida si tiene Respuestas.
 * ponytail: vale para el primer nivel. La regla del ancestro oculto llega con las
 * ramas (#73), que se piden siempre a partir de un padre ya comprobado.
 */
export function visibleWhere(viewer: Viewer): Prisma.CommentWhereInput {
  const shown: Prisma.CommentWhereInput[] = [{ status: "VISIBLE" }];
  if (viewer?.role === "MODERATOR") shown.push({ status: "HIDDEN" });
  else if (viewer) shown.push({ status: "HIDDEN", authorId: viewer.id });
  return { OR: [...shown, { status: "DELETED", replies: { some: { OR: shown } } }] };
}

const nodeSelect = (viewer: Viewer) =>
  ({
    id: true,
    parentId: true,
    body: true,
    status: true,
    createdAt: true,
    likeCount: true,
    // Solo `@username` y avatar salen de la base: ni `name` ni email.
    author: { select: { username: true, image: true, role: true } },
    _count: { select: { replies: { where: visibleWhere(viewer) } } },
  }) satisfies Prisma.CommentSelect;

type Row = Prisma.CommentGetPayload<{ select: ReturnType<typeof nodeSelect> }>;

function toNode({ author, _count, ...row }: Row) {
  const deleted = row.status === "DELETED";
  return {
    ...row,
    body: deleted ? "" : row.body,
    likeCount: deleted ? 0 : row.likeCount,
    author: author && {
      username: author.username,
      image: author.image,
      isModerator: author.role === "MODERATOR",
    },
    likedByMe: false,
    replyCount: _count.replies,
    replies: [],
  };
}

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Cursor opaco: huella de orden + Hilo y la clave del último nodo (keyset). */
function readCursor(cursor: string, fingerprint: string) {
  try {
    const [print, likeCount, at, id] = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    const createdAt = new Date(at);
    if (print !== fingerprint || !Number.isInteger(likeCount) || typeof id !== "string") return null;
    if (Number.isNaN(createdAt.getTime())) return null;
    return { likeCount: likeCount as number, createdAt, id };
  } catch {
    return null;
  }
}

export async function listThread(request: Request, thread: ThreadRef) {
  const params = new URL(request.url).searchParams;
  const sort = params.get("sort") ?? "new";
  if (sort !== "new" && sort !== "best") return fail("sort desconocido", 400);
  const limit = Number(params.get("limit") ?? 20);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) return fail("limit fuera de 1..50", 400);

  const fingerprint = `${sort}:${thread.seriesId}:${thread.chapterId ?? ""}`;
  const cursor = params.get("cursor");
  let after: Prisma.CommentWhereInput = {};
  if (cursor !== null) {
    const last = readCursor(cursor, fingerprint);
    if (!last) return fail("cursor inválido", 400);
    const older: Prisma.CommentWhereInput = {
      OR: [{ createdAt: { lt: last.createdAt } }, { createdAt: last.createdAt, id: { lt: last.id } }],
    };
    after =
      sort === "new"
        ? older
        : { OR: [{ likeCount: { lt: last.likeCount } }, { likeCount: last.likeCount, AND: [older] }] };
  }

  const viewer: Viewer = (await getSession())?.user ?? null;
  const rows = await prisma.comment.findMany({
    where: { ...thread, parentId: null, AND: [visibleWhere(viewer), after] },
    orderBy: [
      ...(sort === "best" ? [{ likeCount: "desc" as const }] : []),
      { createdAt: "desc" },
      { id: "desc" },
    ],
    take: limit + 1,
    select: nodeSelect(viewer),
  });
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const nextCursor =
    rows.length > limit && last
      ? Buffer.from(
          JSON.stringify([fingerprint, last.likeCount, last.createdAt, last.id]),
          "utf8",
        ).toString("base64url")
      : null;
  return NextResponse.json(
    { items: page.map(toNode), nextCursor },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function createComment(request: Request, thread: ThreadRef) {
  const viewer = (await getSession())?.user;
  if (!viewer) return fail("sesión requerida", 401);

  const payload: unknown = await request.json().catch(() => null);
  const raw = (payload as { body?: unknown } | null)?.body;
  if (typeof raw !== "string") return fail("body debe ser texto", 400);
  // Texto plano: se conservan los saltos de línea y se quita el resto de controles.
  const body = raw.replace(/\r\n?/g, "\n").replace(/(?!\n)\p{Cc}/gu, "").trim();
  if (body === "") return fail("EMPTY_BODY", 400);
  if ([...body].length > 2000) return fail("BODY_TOO_LONG", 400);
  if (!viewer.username) return fail("USERNAME_REQUIRED", 409);

  const result = await prisma.$transaction(async (tx) => {
    // Un cerrojo por cuenta: sin él, dos envíos a la vez pasan los dos el conteo.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${viewer.id}))`;
    const wait = await secondsToWait(tx, viewer);
    if (wait > 0) return { wait };
    const row = await tx.comment.create({
      data: { ...thread, authorId: viewer.id, body },
      select: nodeSelect(viewer),
    });
    return { row };
  });
  if (!result.row) {
    return NextResponse.json(
      { error: "RATE_LIMITED" },
      { status: 429, headers: { "Retry-After": String(result.wait) } },
    );
  }
  return NextResponse.json(toNode(result.row), { status: 201 });
}

const DAY = 86_400;

/** [segundos de la ventana, Comentarios que caben en ella]. */
const LIMITS = {
  standard: [[10, 1], [3600, 20], [DAY, 100]],
  fresh: [[60, 1], [3600, 5], [DAY, 20]],
};

/**
 * Cuánto le falta a la cuenta para poder publicar (#72); 0 si ya puede. Cuenta
 * las filas recientes de `Comment`, también las eliminadas: borrar no da cupo.
 */
async function secondsToWait(tx: Prisma.TransactionClient, author: { id: string; createdAt: Date }) {
  const now = Date.now();
  const limits = now - author.createdAt.getTime() < DAY * 1000 ? LIMITS.fresh : LIMITS.standard;
  const recent = await tx.comment.findMany({
    where: { authorId: author.id, createdAt: { gt: new Date(now - DAY * 1000) } },
    orderBy: { createdAt: "desc" },
    take: Math.max(...limits.map(([, max]) => max)),
    select: { createdAt: true },
  });
  // Una ventana está llena mientras su Comentario número `max` siga dentro.
  const waits = limits.map(([seconds, max]) => {
    const oldest = recent[max - 1];
    return oldest ? Math.ceil((oldest.createdAt.getTime() + seconds * 1000 - now) / 1000) : 0;
  });
  return Math.max(0, ...waits);
}

/**
 * El autor elimina su Comentario (#72): el cuerpo se borra de la base y sus
 * Reportes abiertos quedan resueltos. Repetirlo no cambia nada.
 */
export async function deleteComment(id: string) {
  const viewer = (await getSession())?.user;
  if (!viewer) return fail("sesión requerida", 401);

  const comment = await prisma.comment.findUnique({ where: { id }, select: { authorId: true, status: true } });
  if (!comment) return fail("Comentario inexistente", 404);
  if (comment.authorId !== viewer.id) return fail("FORBIDDEN", 403);

  if (comment.status !== "DELETED") {
    const now = new Date();
    await prisma.$transaction([
      // Condicional: si un Moderador eliminó entre la lectura y esta escritura, su cuerpo (auditoría) no se pisa.
      prisma.comment.updateMany({
        where: { id, status: { not: "DELETED" } },
        data: { status: "DELETED", body: "", deletedById: viewer.id, deletedAt: now },
      }),
      prisma.commentReport.updateMany({
        where: { commentId: id, status: "OPEN" },
        data: { status: "RESOLVED", resolvedAt: now },
      }),
    ]);
  }
  return new NextResponse(null, { status: 204 });
}

/** Hilo de Serie; una Serie retirada (#44) no tiene. */
export async function seriesThread(seriesId: string): Promise<ThreadRef | null> {
  const serie = await prisma.series.findFirst({
    where: { id: seriesId, deletedAt: null },
    select: { id: true },
  });
  return serie && { seriesId: serie.id, chapterId: null };
}

export async function chapterThread(chapterId: string): Promise<ThreadRef | null> {
  const chapter = await prisma.chapter.findFirst({
    where: { id: chapterId, series: { deletedAt: null } },
    select: { id: true, seriesId: true },
  });
  return chapter && { seriesId: chapter.seriesId, chapterId: chapter.id };
}

export const threadNotFound = () => fail("Hilo inexistente", 404);
