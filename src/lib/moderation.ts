import { NextResponse } from "next/server";

import type { Prisma } from "@/generated/prisma/client";
import { imageOf } from "@/lib/comment-images";
import { deleteComment } from "@/lib/comments";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/session";

const PAGE_SIZE = 20;

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** El Moderador con sesión, o la respuesta 401/403 que rechaza la petición. */
async function moderator() {
  const viewer = (await getSession())?.user;
  if (!viewer) return fail("sesión requerida", 401);
  return viewer.role === "MODERATOR" ? viewer : fail("FORBIDDEN", 403);
}

const commentSelect = {
  id: true,
  parentId: true,
  authorId: true,
  body: true,
  status: true,
  deletedAt: true,
  createdAt: true,
  imageKey: true,
  imageSpoiler: true,
  author: { select: { username: true, image: true, commentsBlockedAt: true } },
} satisfies Prisma.CommentSelect;

type QueuedComment = Prisma.CommentGetPayload<{ select: typeof commentSelect }>;

/** El cuerpo de lo eliminado se conserva para auditoría, pero la API nunca lo sirve. */
const served = ({ author, deletedAt, imageKey, imageSpoiler, ...comment }: QueuedComment) => {
  const deleted = deletedAt !== null || comment.status === "DELETED";
  return {
    ...comment,
    image: deleted ? null : imageOf({ id: comment.id, imageKey, imageSpoiler }),
    status: deletedAt ? ("DELETED" as const) : comment.status,
    body: deleted ? "" : comment.body,
    author: author && { username: author.username, image: author.image, blocked: author.commentsBlockedAt !== null },
  };
};

/**
 * La cadena de padres de un Comentario, de la raíz al más cercano.
 * ponytail: una consulta por nivel y por Reporte; un CTE recursivo si la cola pesa.
 */
async function parentsOf(parentId: string | null) {
  const chain: ReturnType<typeof served>[] = [];
  while (parentId) {
    const parent: QueuedComment = await prisma.comment.findUniqueOrThrow({ where: { id: parentId }, select: commentSelect });
    chain.unshift(served(parent));
    parentId = parent.parentId;
  }
  return chain;
}

function readCursor(cursor: string) {
  try {
    const [at, id] = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    const createdAt = new Date(at);
    return Number.isNaN(createdAt.getTime()) || typeof id !== "string" ? null : { createdAt, id };
  } catch {
    return null;
  }
}

/** Cola de Reportes abiertos, del más viejo al más nuevo (#80). No expone emails. */
export async function listReports(request: Request) {
  const viewer = await moderator();
  if (viewer instanceof NextResponse) return viewer;

  const params = new URL(request.url).searchParams;
  if ((params.get("status") ?? "open") !== "open") return fail("status desconocido", 400);
  const cursor = params.get("cursor");
  const last = cursor === null ? null : readCursor(cursor);
  if (cursor !== null && !last) return fail("cursor inválido", 400);

  const rows = await prisma.commentReport.findMany({
    where: {
      status: "OPEN",
      ...(last
        ? { OR: [{ createdAt: { gt: last.createdAt } }, { createdAt: last.createdAt, id: { gt: last.id } }] }
        : {}),
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: PAGE_SIZE + 1,
    select: {
      id: true,
      reason: true,
      note: true,
      createdAt: true,
      reporter: { select: { username: true } },
      comment: {
        select: {
          ...commentSelect,
          series: { select: { slug: true, title: true } },
          chapter: { select: { externalId: true } },
          _count: { select: { reports: { where: { status: "OPEN" } } } },
        },
      },
    },
  });
  const page = rows.slice(0, PAGE_SIZE);
  const tail = page.at(-1);
  const items = await Promise.all(
    page.map(async ({ comment: { series, chapter, _count, ...comment }, reporter, ...report }) => {
      const path = chapter ? `/capitulo/${encodeURIComponent(chapter.externalId)}` : "";
      return {
        ...report,
        reporter: reporter?.username ?? null,
        reportCount: _count.reports,
        serie: series.title,
        url: `/series/${series.slug}${path}#comentario-${comment.id}`,
        comment: served(comment),
        parents: await parentsOf(comment.parentId),
      };
    }),
  );
  return NextResponse.json(
    {
      items,
      nextCursor:
        rows.length > PAGE_SIZE && tail
          ? Buffer.from(JSON.stringify([tail.createdAt, tail.id])).toString("base64url")
          : null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

const done = () => new NextResponse(null, { status: 204 });

const field = async (request: Request, name: string) =>
  ((await request.json().catch(() => null)) as Record<string, unknown> | null)?.[name];

/** Ocultar (con la rama, por la regla de visibilidad), restaurar o eliminar (#80). Idempotente. */
export async function moderateComment(request: Request, id: string) {
  const viewer = await moderator();
  if (viewer instanceof NextResponse) return viewer;
  const action = await field(request, "action");
  if (action === "delete") return deleteComment(id);
  if (action !== "hide" && action !== "restore") return fail("action desconocida", 400);

  const [from, to] = action === "hide" ? (["VISIBLE", "HIDDEN"] as const) : (["HIDDEN", "VISIBLE"] as const);
  const moderated = { moderatedById: viewer.id, moderatedAt: new Date() };
  // Restaurar lo que se eliminó estando oculto lo deja como lápida, no como visible.
  const [gone, moved] = await prisma.$transaction([
    prisma.comment.updateMany({ where: { id, status: from, deletedAt: { not: null } }, data: { status: "DELETED", ...moderated } }),
    prisma.comment.updateMany({ where: { id, status: from, deletedAt: null }, data: { status: to, ...moderated } }),
  ]);
  if (gone.count + moved.count === 0 && !(await prisma.comment.count({ where: { id, status: to } }))) {
    return fail("Comentario inexistente", 404);
  }
  return done();
}

/** Resuelve o descarta un Reporte abierto. Repetirlo no cambia nada. */
export async function closeReport(request: Request, id: string) {
  const viewer = await moderator();
  if (viewer instanceof NextResponse) return viewer;
  const status = await field(request, "status");
  if (status !== "resolved" && status !== "dismissed") return fail("status desconocido", 400);
  if (!(await prisma.commentReport.count({ where: { id } }))) return fail("Reporte inexistente", 404);
  await prisma.commentReport.updateMany({
    where: { id, status: "OPEN" },
    data: { status: status === "resolved" ? "RESOLVED" : "DISMISSED", resolvedAt: new Date(), resolvedById: viewer.id },
  });
  return done();
}

/** Bloquea los comentarios de una cuenta y oculta en bloque los visibles (#80). */
export async function blockComments(request: Request, userId: string) {
  const viewer = await moderator();
  if (viewer instanceof NextResponse) return viewer;
  const raw = await field(request, "reason");
  const reason = typeof raw === "string" ? raw.replace(/\0/g, "").trim() : "";
  if (!reason || [...reason].length > 500) return fail("reason debe tener de 1 a 500 caracteres", 400);
  if (!(await prisma.user.count({ where: { id: userId } }))) return fail("Usuario inexistente", 404);

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    // El cerrojo de `createComment`: un envío en curso termina antes y también se oculta.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;
    await tx.user.update({ where: { id: userId }, data: { commentsBlockedAt: now, commentsBlockedReason: reason } });
    await tx.comment.updateMany({
      where: { authorId: userId, status: "VISIBLE" },
      data: { status: "HIDDEN", moderatedById: viewer.id, moderatedAt: now },
    });
  });
  return done();
}

/** Desbloquea; los Comentarios ocultos siguen ocultos. */
export async function unblockComments(userId: string) {
  const viewer = await moderator();
  if (viewer instanceof NextResponse) return viewer;
  await prisma.user.updateMany({ where: { id: userId }, data: { commentsBlockedAt: null, commentsBlockedReason: null } });
  return done();
}
