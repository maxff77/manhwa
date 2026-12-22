import { NextResponse } from "next/server";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/session";

const PAGE_SIZE = 20;

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/**
 * Las Notificaciones que se pueden mostrar: ni su Comentario ni ningún ancestro
 * oculto (docs/specs/comments.md), ni eliminado el propio. La fila se conserva.
 */
async function listableWhere(userId: string): Promise<Prisma.NotificationWhereInput> {
  const hidden = await prisma.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE chain AS (
      SELECT n.id, c."parentId", c.status FROM notifications n JOIN comments c ON c.id = n."commentId" WHERE n."userId" = ${userId}
      UNION ALL
      SELECT chain.id, c."parentId", c.status FROM chain JOIN comments c ON c.id = chain."parentId"
    )
    SELECT DISTINCT id FROM chain WHERE status = 'HIDDEN'`;
  return {
    userId,
    id: { notIn: hidden.map((row) => row.id) },
    comment: { status: "VISIBLE", series: { deletedAt: null } },
  };
}

/** Una Respuesta avisa al autor del padre, nunca a sí mismo (#77). */
export async function notifyReply(tx: Prisma.TransactionClient, parentId: string, commentId: string, actorId: string) {
  const parent = await tx.comment.findUnique({ where: { id: parentId }, select: { authorId: true } });
  if (!parent?.authorId || parent.authorId === actorId) return;
  await tx.notification.create({ data: { userId: parent.authorId, actorId, commentId, type: "REPLY" } });
}

/**
 * Una Mención avisa a cada mencionado (#78), nunca a sí mismo ni a quien ya recibe REPLY por
 * el mismo Comentario. Repetirla (al editar) no duplica el aviso.
 */
export async function notifyMentions(tx: Prisma.TransactionClient, userIds: string[], commentId: string, actorId: string) {
  if (userIds.length === 0) return;
  const replied = await tx.notification.findMany({ where: { commentId, type: "REPLY" }, select: { userId: true } });
  const skip = new Set([actorId, ...replied.map((n) => n.userId)]);
  await tx.notification.createMany({
    data: userIds.filter((userId) => !skip.has(userId)).map((userId) => ({ userId, actorId, commentId, type: "MENTION" })),
    skipDuplicates: true,
  });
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

export async function listNotifications(request: Request) {
  const viewer = (await getSession())?.user;
  if (!viewer) return fail("sesión requerida", 401);

  const cursor = new URL(request.url).searchParams.get("cursor");
  const last = cursor === null ? null : readCursor(cursor);
  if (cursor !== null && !last) return fail("cursor inválido", 400);

  const where = await listableWhere(viewer.id);
  const [rows, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: last
        ? { AND: [where, { OR: [{ createdAt: { lt: last.createdAt } }, { createdAt: last.createdAt, id: { lt: last.id } }] }] }
        : where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: PAGE_SIZE + 1,
      select: {
        id: true,
        type: true,
        createdAt: true,
        readAt: true,
        actor: { select: { username: true, image: true } },
        comment: {
          select: {
            id: true,
            body: true,
            series: { select: { slug: true } },
            chapter: { select: { externalId: true } },
          },
        },
      },
    }),
    prisma.notification.count({ where: { AND: [where, { readAt: null }] } }),
  ]);

  const page = rows.slice(0, PAGE_SIZE);
  const tail = page.at(-1);
  return NextResponse.json(
    {
      items: page.map(({ comment, ...row }) => {
        const chapter = comment.chapter ? `/capitulo/${encodeURIComponent(comment.chapter.externalId)}` : "";
        return {
          ...row,
          url: `/series/${comment.series.slug}${chapter}#comentario-${comment.id}`,
          // El extracto no destapa spoilers: en el panel no hay cómo pulsarlos.
          excerpt: [...comment.body.replace(/>![\s\S]+?!</g, "[spoiler]")].slice(0, 120).join(""),
        };
      }),
      nextCursor:
        rows.length > PAGE_SIZE && tail
          ? Buffer.from(JSON.stringify([tail.createdAt, tail.id])).toString("base64url")
          : null,
      unreadCount,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** Marca leída una Notificación propia, o todas si no se da `id`. Idempotente. */
export async function markRead(id?: string) {
  const viewer = (await getSession())?.user;
  if (!viewer) return fail("sesión requerida", 401);

  if (id && !(await prisma.notification.count({ where: { id, userId: viewer.id } }))) {
    return fail("Notificación inexistente", 404);
  }
  await prisma.notification.updateMany({
    where: { userId: viewer.id, id, readAt: null },
    data: { readAt: new Date() },
  });
  return new NextResponse(null, { status: 204 });
}
