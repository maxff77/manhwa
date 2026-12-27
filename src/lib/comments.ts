import { after, NextResponse } from "next/server";

import { CommentReportReason } from "@/generated/prisma/enums";
import { Prisma } from "@/generated/prisma/client";
import { EDIT_WINDOW_MS, NEW_ACCOUNT_MS } from "@/lib/comment-edit";
import { hasLink, MAX_BODY, plainComment } from "@/lib/comment-format";
import { getImage, IMAGE_TYPE, imageOf, MAX_IMAGE_BYTES, putImage, reencode, removeImage } from "@/lib/comment-images";
import { prisma } from "@/lib/db";
import { MAX_MENTIONS, mentionedIn } from "@/lib/mentions";
import { notifyMentions, notifyReply, pushNotifications } from "@/lib/notifications";
import { REACTIONS, type ReactionSummary, type ReactionType } from "@/lib/reactions";
import { getSession } from "@/lib/session";

/** Un Hilo: el de la Serie (`chapterId` null) o el de un Capítulo (docs/specs/comments.md). */
export type ThreadRef = { seriesId: string; chapterId: string | null };

type Viewer = { id: string; role?: string | null } | null;

/**
 * Visibilidad de un Comentario de la Serie para quien consulta: lo oculto solo lo
 * ven su autor y los Moderadores; lo eliminado queda como lápida si debajo, a
 * cualquier profundidad, hay algo que ve. Lo oculto que no ve corta la cadena.
 * El ancestro oculto lo resuelve `branchOpen`: las ramas se piden siempre a partir de un padre ya comprobado.
 * ponytail: recorre los Comentarios de la Serie en cada consulta; un contador de
 * descendientes visibles en la fila si llega a pesar.
 */
async function visibleWhere(viewer: Viewer, seriesId: string): Promise<Prisma.CommentWhereInput> {
  const moderator = viewer?.role === "MODERATOR";
  const hidden: Prisma.CommentWhereInput[] = moderator ? [{ status: "HIDDEN" }] : viewer ? [{ status: "HIDDEN", authorId: viewer.id }] : [];
  const seesHidden = moderator ? Prisma.sql`true` : viewer ? Prisma.sql`"authorId" = ${viewer.id}` : Prisma.sql`false`;
  // Lápidas: se sube desde lo que se ve mientras el padre esté eliminado.
  const tombstones = await prisma.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE seen AS (
      SELECT id, "parentId", (status = 'DELETED' OR "deletedAt" IS NOT NULL) AS gone
      FROM comments WHERE "seriesId" = ${seriesId} AND (status <> 'HIDDEN' OR ${seesHidden})
    ), alive AS (
      SELECT p.id, p."parentId" FROM seen p JOIN seen c ON c."parentId" = p.id WHERE p.gone AND NOT c.gone
      UNION
      SELECT p.id, p."parentId" FROM alive JOIN seen p ON p.id = alive."parentId" WHERE p.gone
    )
    SELECT id FROM alive`;
  // Lo oculto que además se eliminó (`deletedAt`) solo cuenta como lápida (#80).
  return {
    OR: [
      { status: "VISIBLE" },
      ...hidden.map((where) => ({ ...where, deletedAt: null })),
      { id: { in: tombstones.map((row) => row.id) } },
    ],
  };
}

const leafSelect = (visible: Prisma.CommentWhereInput) =>
  ({
    id: true,
    parentId: true,
    body: true,
    status: true,
    createdAt: true,
    editedAt: true,
    deletedAt: true,
    likeCount: true,
    imageKey: true,
    imageSpoiler: true,
    // Solo `@username` y avatar salen de la base: ni `name` ni email.
    author: { select: { username: true, image: true, role: true } },
    _count: { select: { replies: { where: visible } } },
  }) satisfies Prisma.CommentSelect;

/** Nodo con su vista previa: las 2 Respuestas directas más viejas que ve quien consulta. */
const nodeSelect = (visible: Prisma.CommentWhereInput) =>
  ({
    ...leafSelect(visible),
    replies: {
      where: visible,
      orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }],
      take: 2,
      select: leafSelect(visible),
    },
  }) satisfies Prisma.CommentSelect;

type Leaf = Prisma.CommentGetPayload<{ select: ReturnType<typeof leafSelect> }>;
type Row = Leaf & { replies: Leaf[] };

function toNode({ replies, ...row }: Row) {
  return { ...toLeaf(row), replies: replies.map(toLeaf) };
}

function toLeaf({ author, _count, deletedAt, imageKey, imageSpoiler, ...row }: Leaf) {
  // Lo eliminado estando oculto sigue `HIDDEN` en la base para no devolver su rama (#80).
  const deleted = row.status === "DELETED" || deletedAt !== null;
  return {
    ...row,
    status: deleted ? ("DELETED" as const) : row.status,
    body: deleted ? "" : row.body,
    image: deleted ? null : imageOf({ id: row.id, imageKey, imageSpoiler }),
    likeCount: deleted ? 0 : row.likeCount,
    author: author && {
      username: author.username,
      image: author.image,
      isModerator: author.role === "MODERATOR",
    },
    /** Los username mencionados que existen: lo que el Hilo resalta. */
    mentions: [] as string[],
    reactions: {} as Partial<Record<ReactionType, number>>,
    myReaction: null as ReactionType | null,
    replyCount: _count.replies,
    replies: [] as never[],
  };
}

/** Conteo por emoji de unos Comentarios y la Reacción de quien consulta. */
async function reactionsOf(ids: string[], viewer: Viewer) {
  const where = { commentId: { in: ids } };
  const [counts, mine] = await Promise.all([
    prisma.commentReaction.groupBy({ by: ["commentId", "type"], where, _count: { _all: true } }),
    viewer ? prisma.commentReaction.findMany({ where: { ...where, userId: viewer.id } }) : [],
  ]);
  return (id: string): ReactionSummary => ({
    reactions: Object.fromEntries(counts.filter((c) => c.commentId === id).map((c) => [c.type, c._count._all])),
    myReaction: mine.find((r) => r.commentId === id)?.type ?? null,
  });
}

/** Nodos de un Hilo o de una rama con sus Reacciones; lo eliminado no las muestra. */
async function toNodes(rows: Row[], viewer: Viewer) {
  const nodes = rows.map(toNode);
  const all = nodes.flatMap((n) => [n, ...n.replies]).filter((n) => n.status !== "DELETED");
  const [summaryFor, users] = await Promise.all([
    reactionsOf(all.map((n) => n.id), viewer),
    usersNamed([...new Set(all.flatMap((n) => mentionedIn(n.body)))]),
  ]);
  const exists = new Set(users.map((u) => u.username));
  for (const node of all) {
    Object.assign(node, summaryFor(node.id), { mentions: mentionedIn(node.body).filter((name) => exists.has(name)) });
  }
  return nodes;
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

function writeCursor(fingerprint: string, last: { likeCount: number; createdAt: Date; id: string }) {
  return Buffer.from(JSON.stringify([fingerprint, last.likeCount, last.createdAt, last.id]), "utf8").toString("base64url");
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
  const visible = await visibleWhere(viewer, thread.seriesId);
  const rows = await prisma.comment.findMany({
    where: { ...thread, parentId: null, AND: [visible, after] },
    orderBy: [
      ...(sort === "best" ? [{ likeCount: "desc" as const }] : []),
      { createdAt: "desc" },
      { id: "desc" },
    ],
    take: limit + 1,
    select: nodeSelect(visible),
  });
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const nextCursor = rows.length > limit && last ? writeCursor(fingerprint, last) : null;
  return NextResponse.json(
    { items: await toNodes(page, viewer), nextCursor },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * La rama de `id` se abre si ningún ancestro oculto se le esconde a quien consulta
 * (docs/specs/comments.md, «visibilidad efectiva»). Un ancestro eliminado no estorba.
 * Devuelve la Serie de la rama abierta, o null.
 * ponytail: una consulta por nivel; un CTE recursivo si las ramas muy hondas pesan.
 */
async function branchOpen(viewer: Viewer, id: string) {
  let at: string | null = id;
  let seriesId: string | null = null;
  while (at) {
    const node: { parentId: string | null; status: string; authorId: string | null; seriesId: string } | null =
      await prisma.comment.findUnique({ where: { id: at }, select: { parentId: true, status: true, authorId: true, seriesId: true } });
    if (!node) return null;
    if (node.status === "HIDDEN" && viewer?.role !== "MODERATOR" && node.authorId !== viewer?.id) return null;
    seriesId = node.seriesId;
    at = node.parentId;
  }
  return seriesId;
}

/** Respuestas directas de un Comentario, de más vieja a más nueva (#73). */
export async function listReplies(request: Request, parentId: string) {
  const viewer: Viewer = (await getSession())?.user ?? null;
  const seriesId = await branchOpen(viewer, parentId);
  if (!seriesId) return fail("Comentario inexistente", 404);

  const params = new URL(request.url).searchParams;
  const limit = Number(params.get("limit") ?? 10);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) return fail("limit fuera de 1..50", 400);

  const fingerprint = `replies:${parentId}`;
  const cursor = params.get("cursor");
  let after: Prisma.CommentWhereInput = {};
  if (cursor !== null) {
    const last = readCursor(cursor, fingerprint);
    if (!last) return fail("cursor inválido", 400);
    after = {
      OR: [{ createdAt: { gt: last.createdAt } }, { createdAt: last.createdAt, id: { gt: last.id } }],
    };
  }

  const visible = await visibleWhere(viewer, seriesId);
  const rows = await prisma.comment.findMany({
    where: { parentId, AND: [visible, after] },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: limit + 1,
    select: nodeSelect(visible),
  });
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const nextCursor = rows.length > limit && last ? writeCursor(fingerprint, last) : null;
  return NextResponse.json(
    { items: await toNodes(page, viewer), nextCursor },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** Un Comentario suelto, para su permalink (#77), con el Hilo al que pertenece. */
export async function getComment(id: string) {
  const viewer: Viewer = (await getSession())?.user ?? null;
  const branchSeriesId = await branchOpen(viewer, id);
  if (!branchSeriesId) return fail("Comentario inexistente", 404);
  const visible = await visibleWhere(viewer, branchSeriesId);
  const row = await prisma.comment.findFirst({
    where: { id, series: { deletedAt: null }, AND: [visible] },
    select: { ...nodeSelect(visible), seriesId: true, chapterId: true },
  });
  if (!row) return fail("Comentario inexistente", 404);
  const { seriesId, chapterId, ...rest } = row;
  const [node] = await toNodes([rest], viewer);
  const thread = chapterId ? `/api/chapters/${chapterId}/comments` : `/api/series/${seriesId}/comments`;
  return NextResponse.json({ node, thread }, { headers: { "Cache-Control": "no-store" } });
}

/** Dónde cae una Respuesta a `id`: el Hilo del padre. Un padre oculto o eliminado no la admite. */
export async function replyThread(id: string): Promise<(ThreadRef & { parentId: string }) | null> {
  const parent = await prisma.comment.findUnique({
    where: { id },
    select: { seriesId: true, chapterId: true, status: true },
  });
  if (!parent || parent.status !== "VISIBLE" || !(await branchOpen(null, id))) return null;
  return { seriesId: parent.seriesId, chapterId: parent.chapterId, parentId: id };
}

/** Los Usuarios a los que apuntan esos username; un `@` sin Usuario queda como texto. */
async function usersNamed(usernames: string[]) {
  if (usernames.length === 0) return [];
  return prisma.user.findMany({ where: { username: { in: usernames } }, select: { id: true, username: true } });
}

const bodyField = async (request: Request) =>
  ((await request.json().catch(() => null)) as { body?: unknown } | null)?.body;

/** El texto de un Comentario ya limpio y a quién menciona (#78), o la respuesta 400 que lo rechaza. */
async function readBody(raw: unknown, viewer: { createdAt: Date }) {
  if (typeof raw !== "string") return fail("body debe ser texto", 400);
  // Texto plano: se conservan los saltos de línea y se quita el resto de controles.
  const body = raw.replace(/\r\n?/g, "\n").replace(/(?!\n)\p{Cc}/gu, "").trim();
  if (plainComment(body).trim() === "") return fail("EMPTY_BODY", 400);
  if ([...body].length > MAX_BODY) return fail("BODY_TOO_LONG", 400);
  if (hasLink(body) && Date.now() - viewer.createdAt.getTime() < NEW_ACCOUNT_MS) return fail("LINKS_TOO_NEW", 403);
  const mentioned = await usersNamed(mentionedIn(body));
  if (mentioned.length > MAX_MENTIONS) return fail("TOO_MANY_MENTIONS", 400);
  return { body, mentioned };
}

export async function createComment(request: Request, thread: ThreadRef & { parentId?: string }) {
  const viewer = (await getSession())?.user;
  if (!viewer) return fail("sesión requerida", 401);

  // ponytail: sin `Content-Length` (envío por trozos) el cuerpo se lee entero antes de medirlo;
  // el tope de verdad en ese caso lo pone el proxy de delante.
  if (Number(request.headers.get("content-length")) > MAX_IMAGE_BYTES + 64 * 1024) return fail("IMAGE_TOO_LARGE", 400);
  // Con Imagen adjunta (#81) llega como multipart; sin ella, como JSON.
  const form = request.headers.get("content-type")?.startsWith("multipart/form-data")
    ? await request.formData().catch(() => null)
    : null;
  const text = await readBody(form ? form.get("body") : await bodyField(request), viewer);
  if (text instanceof NextResponse) return text;
  const { body } = text;
  if (!viewer.username) return fail("USERNAME_REQUIRED", 409);

  // Una sola imagen por Comentario y siempre como archivo: lo demás se rechaza, no se ignora.
  const files = form?.getAll("image") ?? [];
  const file = files[0];
  if (files.length > 1 || typeof file === "string") return fail("INVALID_IMAGE", 400);
  let image: { imageKey: string; imageType: string; imageBytes: number; imageSpoiler: boolean } | undefined;
  if (file) {
    if (Date.now() - viewer.createdAt.getTime() < DAY * 1000) return fail("ACCOUNT_TOO_NEW", 403);
    if (file.size > MAX_IMAGE_BYTES) return fail("IMAGE_TOO_LARGE", 400);
    const encoded = await reencode(file);
    if (!encoded) return fail("INVALID_IMAGE", 400);
    // Se sube antes de la transacción (no se espera a R2 con el cerrojo tomado) y se borra si no se publica.
    image = {
      imageKey: await putImage(encoded),
      imageType: IMAGE_TYPE,
      imageBytes: encoded.data.length,
      imageSpoiler: form!.get("spoiler") === "true",
    };
  }

  // Si falla el descarte, queda un huérfano: no debe tapar la respuesta ni el error original.
  const discard = async () => {
    if (image) await removeImage(image.imageKey).catch((error) => console.error("imagen huérfana", image.imageKey, error));
  };

  const result = await prisma.$transaction(async (tx) => {
    // Un cerrojo por cuenta: sin él, dos envíos a la vez pasan los dos el conteo.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${viewer.id}))`;
    // Se mira en la base y bajo el cerrojo: el bloqueo (#80) toma el mismo, así nada se cuela.
    const { commentsBlockedAt, commentPush } = await tx.user.findUniqueOrThrow({ where: { id: viewer.id }, select: { commentsBlockedAt: true, commentPush: true } });
    if (commentsBlockedAt) return { blocked: true as const };
    if (thread.parentId) {
      // Como al reportar: ocultar o eliminar el padre a la vez espera, o ya se ve aquí.
      const [parent] = await tx.$queryRaw<{ status: string }[]>`SELECT status::text FROM comments WHERE id = ${thread.parentId} FOR SHARE`;
      if (parent?.status !== "VISIBLE") return { gone: true as const };
    }
    const wait = Math.max(await secondsToWait(tx, viewer), image ? await secondsToImage(tx, viewer.id) : 0);
    if (wait > 0) return { wait };
    const row = await tx.comment.create({
      data: { ...thread, ...image, authorId: viewer.id, body },
      // Recién creado no tiene Respuestas: no hace falta calcular la visibilidad de quien publica.
      select: nodeSelect({ status: "VISIBLE" }),
    });
    const replied = thread.parentId ? await notifyReply(tx, thread.parentId, row.id, viewer.id) : [];
    // Después de la Respuesta: quien ya recibe REPLY no recibe además MENTION.
    const mentioned = await notifyMentions(tx, text.mentioned.map((u) => u.id), row.id, viewer.id);
    // El push se ofrece una sola vez: con el primer Comentario de la cuenta (#83).
    const offerPush = !commentPush && (await tx.comment.count({ where: { authorId: viewer.id } })) === 1;
    return { row, notified: [...replied, ...mentioned], offerPush };
  }).catch(async (error) => {
    await discard();
    throw error;
  });
  if (!("row" in result)) await discard();
  if ("blocked" in result) return fail("COMMENTS_BLOCKED", 403);
  if ("gone" in result) return fail("Comentario inexistente", 404);
  if ("wait" in result) return rateLimited(result.wait!);
  // Tras responder: publicar no espera al servicio push.
  after(() => pushNotifications(result.notified!, result.row!.id));
  return NextResponse.json(
    { ...toNode(result.row), mentions: text.mentioned.map((u) => u.username), offerPush: result.offerPush || undefined },
    { status: 201 },
  );
}

const DAY = 86_400;

type Limits = [seconds: number, max: number][];

/** [segundos de la ventana, Comentarios que caben en ella]. */
const LIMITS: Record<"standard" | "fresh", Limits> = {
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
  return untilFree(recent, limits, now);
}

const IMAGES_PER_DAY = 10;

/** Lo mismo para las imágenes (#81): 10 al día, contando las de Comentarios ya eliminados. */
async function secondsToImage(tx: Prisma.TransactionClient, authorId: string) {
  const now = Date.now();
  const recent = await tx.comment.findMany({
    where: { authorId, imageBytes: { not: null }, createdAt: { gt: new Date(now - DAY * 1000) } },
    orderBy: { createdAt: "desc" },
    take: IMAGES_PER_DAY,
    select: { createdAt: true },
  });
  return untilFree(recent, [[DAY, IMAGES_PER_DAY]], now);
}

/** Segundos hasta que quepa otra fila; `recent` va de la más nueva a la más vieja. */
function untilFree(recent: { createdAt: Date }[], limits: Limits, now: number) {
  // Una ventana está llena mientras su fila número `max` siga dentro.
  const waits = limits.map(([seconds, max]) => {
    const oldest = recent[max - 1];
    return oldest ? Math.ceil((oldest.createdAt.getTime() + seconds * 1000 - now) / 1000) : 0;
  });
  return Math.max(0, ...waits);
}

const rateLimited = (wait: number) =>
  NextResponse.json({ error: "RATE_LIMITED" }, { status: 429, headers: { "Retry-After": String(wait) } });

/**
 * Elimina un Comentario: el autor (#72), cuyo cuerpo se borra de la base, o un
 * Moderador (#80), que lo conserva para auditoría. Sus Reportes abiertos quedan
 * resueltos. Repetirlo no cambia nada.
 */
export async function deleteComment(id: string) {
  const viewer = (await getSession())?.user;
  if (!viewer) return fail("sesión requerida", 401);

  const comment = await prisma.comment.findUnique({ where: { id }, select: { authorId: true, status: true } });
  if (!comment) return fail("Comentario inexistente", 404);
  const own = comment.authorId === viewer.id;
  if (!own && viewer.role !== "MODERATOR") return fail("FORBIDDEN", 403);

  // La fila queda bloqueada: ocultar a la vez espera, o ya se ve aquí.
  await prisma.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ status: string; deletedAt: Date | null }[]>`SELECT status::text, "deletedAt" FROM comments WHERE id = ${id} FOR UPDATE`;
    if (!row || row.status === "DELETED" || row.deletedAt) return;
    const now = new Date();
    await tx.comment.update({
      where: { id },
      // Lo oculto sigue oculto: convertirlo en lápida devolvería su rama (#80).
      data: { status: row.status === "HIDDEN" ? "HIDDEN" : "DELETED", body: own ? "" : undefined, deletedById: viewer.id, deletedAt: now },
    });
    await tx.commentReport.updateMany({
      where: { commentId: id, status: "OPEN" },
      data: { status: "RESOLVED", resolvedAt: now, resolvedById: own ? null : viewer.id },
    });
  });
  // Fuera de la transacción, y la clave se vacía después: si el borrado falla, repetir el DELETE lo reintenta.
  // ponytail: sin reintento automático, y un borrado en cascada (Serie o Capítulo, solo por SQL hoy) no toca el archivo. Un barrido de claves huérfanas si llega a pasar.
  const pending = await prisma.comment.findFirst({ where: { id, deletedAt: { not: null }, imageKey: { not: null } }, select: { imageKey: true } });
  if (pending) {
    await removeImage(pending.imageKey!);
    await prisma.comment.update({ where: { id }, data: { imageKey: null } });
  }
  return new NextResponse(null, { status: 204 });
}

/**
 * El autor edita su Comentario dentro de los 15 minutos (#75). Sin historial.
 * Lo oculto o eliminado, y las ramas cerradas, no se editan.
 */
export async function editComment(request: Request, id: string) {
  const viewer = (await getSession())?.user;
  if (!viewer) return fail("sesión requerida", 401);

  const comment = await prisma.comment.findUnique({
    where: { id },
    select: { authorId: true, status: true, createdAt: true, body: true },
  });
  if (!comment) return fail("Comentario inexistente", 404);
  if (comment.authorId !== viewer.id) return fail("FORBIDDEN", 403);
  const { commentsBlockedAt } = await prisma.user.findUniqueOrThrow({ where: { id: viewer.id }, select: { commentsBlockedAt: true } });
  if (commentsBlockedAt) return fail("COMMENTS_BLOCKED", 403);
  if (comment.status !== "VISIBLE" || !(await branchOpen(null, id))) return fail("Comentario inexistente", 404);
  const editedAt = new Date();
  if (editedAt.getTime() - comment.createdAt.getTime() > EDIT_WINDOW_MS) return fail("EDIT_WINDOW_CLOSED", 403);

  const text = await readBody(await bodyField(request), viewer);
  if (text instanceof NextResponse) return text;
  const { body } = text;
  // Condicional: si se ocultó o eliminó entre la lectura y esta escritura, no se toca.
  // Solo se avisa a quien no estaba mencionado antes de esta Edición (#78).
  const before = new Set(mentionedIn(comment.body));
  const added = text.mentioned.filter((u) => !before.has(u.username!)).map((u) => u.id);
  const notified = await prisma.$transaction(async (tx) => {
    const { count } = await tx.comment.updateMany({ where: { id, status: "VISIBLE" }, data: { body, editedAt } });
    return count > 0 ? notifyMentions(tx, added, id, viewer.id) : null;
  });
  if (!notified) return fail("Comentario inexistente", 404);
  after(() => pushNotifications(notified, id));
  return NextResponse.json({ body, editedAt, mentions: text.mentioned.map((u) => u.username) });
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

async function readType(request: Request) {
  const payload: unknown = await request.json().catch(() => null);
  const raw = (payload as { type?: unknown } | null)?.type;
  if (typeof raw !== "string" || !Object.hasOwn(REACTIONS, raw)) return fail("type desconocido", 400);
  return raw as ReactionType;
}

/**
 * Deja, cambia (`type`) o quita (null) la Reacción propia (#74). Idempotente.
 * Lo oculto o eliminado, y las ramas cerradas, no la admiten.
 */
export async function setReaction(request: Request | null, commentId: string) {
  const viewer = (await getSession())?.user;
  if (!viewer) return fail("sesión requerida", 401);

  const type = request ? await readType(request) : null;
  if (type instanceof NextResponse) return type;

  const comment = await prisma.comment.findUnique({ where: { id: commentId }, select: { status: true } });
  if (comment?.status !== "VISIBLE" || !(await branchOpen(null, commentId))) {
    return fail("Comentario inexistente", 404);
  }

  const key = { commentId, userId: viewer.id };
  if (type) {
    // ON CONFLICT DO NOTHING + update: repetir la petición a la vez no duplica ni falla.
    await prisma.$transaction([
      prisma.commentReaction.createMany({ data: { ...key, type }, skipDuplicates: true }),
      prisma.commentReaction.updateMany({ where: key, data: { type } }),
    ]);
  } else {
    await prisma.commentReaction.deleteMany({ where: key });
  }

  const [{ likeCount }, summaryFor] = await Promise.all([
    prisma.comment.findUniqueOrThrow({ where: { id: commentId }, select: { likeCount: true } }),
    reactionsOf([commentId], viewer),
  ]);
  return NextResponse.json({ likeCount, ...summaryFor(commentId) });
}

async function threadSummary(thread: ThreadRef, viewer: Viewer) {
  const [counts, mine] = await Promise.all([
    prisma.threadReaction.groupBy({ by: ["type"], where: thread, _count: { _all: true } }),
    viewer ? prisma.threadReaction.findFirst({ where: { ...thread, userId: viewer.id } }) : null,
  ]);
  const summary: ReactionSummary = {
    reactions: Object.fromEntries(counts.map((c) => [c.type, c._count._all])),
    myReaction: mine?.type ?? null,
  };
  return NextResponse.json(summary, { headers: { "Cache-Control": "no-store" } });
}

/** Conteos públicos de la Reacción de Hilo (#76) y la propia si hay sesión. */
export async function getThreadReactions(thread: ThreadRef) {
  return threadSummary(thread, (await getSession())?.user ?? null);
}

/** Deja, cambia (`type`) o quita (null) la Reacción de Hilo propia. Idempotente. */
export async function setThreadReaction(request: Request | null, thread: ThreadRef) {
  const viewer = (await getSession())?.user;
  if (!viewer) return fail("sesión requerida", 401);

  const type = request ? await readType(request) : null;
  if (type instanceof NextResponse) return type;

  const key = { ...thread, userId: viewer.id };
  if (type) {
    await prisma.$transaction([
      prisma.threadReaction.createMany({ data: { ...key, type }, skipDuplicates: true }),
      prisma.threadReaction.updateMany({ where: key, data: { type } }),
    ]);
  } else {
    await prisma.threadReaction.deleteMany({ where: key });
  }
  return threadSummary(thread, viewer);
}

/**
 * Quién ha comentado en el Hilo: las sugerencias al escribir `@` (#78). Solo participantes,
 * para que no sirva para listar Usuarios.
 * ponytail: todos de una vez y el filtro lo hace el cliente; `?q=` si un Hilo junta miles.
 */
export async function listParticipants(thread: ThreadRef) {
  const viewer = (await getSession())?.user;
  if (!viewer) return fail("sesión requerida", 401);
  // Lo que cuelga de un Comentario oculto tampoco se ve: no hace participante a nadie.
  const hidden = await prisma.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE branch AS (
      SELECT id FROM comments WHERE "seriesId" = ${thread.seriesId} AND status = 'HIDDEN'
      UNION
      SELECT c.id FROM comments c JOIN branch ON c."parentId" = branch.id
    )
    SELECT id FROM branch`;
  const items = await prisma.user.findMany({
    where: { id: { not: viewer.id }, username: { not: null }, comments: { some: { ...thread, status: "VISIBLE", id: { notIn: hidden.map((row) => row.id) } } } },
    orderBy: { username: "asc" },
    select: { username: true, image: true },
  });
  return NextResponse.json({ items }, { headers: { "Cache-Control": "no-store" } });
}

/** [segundos de la ventana, Reportes que caben en ella]. */
const REPORT_LIMITS: Limits = [[3600, 10], [DAY, 30]];

/**
 * Reporta un Comentario ajeno (#79): uno por Usuario y Comentario. Solo lo visible
 * lo admite (docs/specs/comments.md) y un Reporte no oculta nada por sí solo.
 */
export async function reportComment(request: Request, commentId: string) {
  const viewer = (await getSession())?.user;
  if (!viewer) return fail("sesión requerida", 401);

  const payload = (await request.json().catch(() => null)) as { reason?: unknown; note?: unknown } | null;
  const reason = Object.values(CommentReportReason).find((r) => r === payload?.reason);
  if (!reason) return fail("reason desconocido", 400);
  if (payload?.note != null && typeof payload.note !== "string") return fail("note debe ser texto", 400);
  const note = payload?.note?.replace(/\0/g, "").trim() || null;
  if (note && [...note].length > 500) return fail("NOTE_TOO_LONG", 400);

  const comment = await prisma.comment.findUnique({ where: { id: commentId }, select: { authorId: true, status: true } });
  if (comment?.status !== "VISIBLE" || !(await branchOpen(null, commentId))) {
    return fail("Comentario inexistente", 404);
  }
  if (comment.authorId === viewer.id) return fail("CANNOT_REPORT_OWN", 400);

  return prisma.$transaction(async (tx) => {
    // El mismo cerrojo por cuenta que al publicar: ni duplicados ni conteos a la vez.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${viewer.id}))`;
    // La fila queda bloqueada hasta el final: una eliminación a la vez espera, o ya se ve aquí.
    const [row] = await tx.$queryRaw<{ status: string }[]>`SELECT status::text FROM comments WHERE id = ${commentId} FOR SHARE`;
    if (row?.status !== "VISIBLE") return fail("Comentario inexistente", 404);
    const key = { commentId, reporterId: viewer.id };
    if (await tx.commentReport.findFirst({ where: key, select: { id: true } })) return fail("ALREADY_REPORTED", 409);
    const now = Date.now();
    const recent = await tx.commentReport.findMany({
      where: { reporterId: viewer.id, createdAt: { gt: new Date(now - DAY * 1000) } },
      orderBy: { createdAt: "desc" },
      take: Math.max(...REPORT_LIMITS.map(([, max]) => max)),
      select: { createdAt: true },
    });
    const wait = untilFree(recent, REPORT_LIMITS, now);
    if (wait > 0) return rateLimited(wait);
    const { id, status } = await tx.commentReport.create({ data: { ...key, reason, note } });
    return NextResponse.json({ id, status }, { status: 201 });
  });
}

/**
 * Sirve la Imagen adjunta con la visibilidad del Comentario (#81). `no-store`:
 * una copia en caché seguiría viéndose después de ocultarlo.
 */
export async function serveImage(id: string) {
  const viewer: Viewer = (await getSession())?.user ?? null;
  if (!(await branchOpen(viewer, id))) return fail("Imagen inexistente", 404);
  const row = await prisma.comment.findFirst({
    where: { id, status: { not: "DELETED" }, deletedAt: null, series: { deletedAt: null } },
    select: { imageKey: true },
  });
  const data = row?.imageKey ? await getImage(row.imageKey) : null;
  if (!data) return fail("Imagen inexistente", 404);
  return new NextResponse(data, {
    headers: { "Content-Type": IMAGE_TYPE, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
