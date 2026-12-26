import { NextResponse } from "next/server";

import type { Prisma } from "@/generated/prisma/client";
import { sendPush } from "@/ingest/alerts";
import { plainComment } from "@/lib/comment-format";
import { prisma } from "@/lib/db";
import { createPushSender } from "@/lib/push";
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
  if (!parent?.authorId || parent.authorId === actorId) return [];
  await tx.notification.create({ data: { userId: parent.authorId, actorId, commentId, type: "REPLY" } });
  return [parent.authorId];
}

/**
 * Una Mención avisa a cada mencionado (#78), nunca a sí mismo ni a quien ya recibe REPLY por
 * el mismo Comentario. Repetirla (al editar) no duplica el aviso.
 */
export async function notifyMentions(tx: Prisma.TransactionClient, userIds: string[], commentId: string, actorId: string) {
  if (userIds.length === 0) return [];
  const replied = await tx.notification.findMany({ where: { commentId, type: "REPLY" }, select: { userId: true } });
  const skip = new Set([actorId, ...replied.map((n) => n.userId)]);
  const created = await tx.notification.createManyAndReturn({
    data: userIds.filter((userId) => !skip.has(userId)).map((userId) => ({ userId, actorId, commentId, type: "MENTION" })),
    skipDuplicates: true,
    select: { userId: true },
  });
  return created.map((n) => n.userId);
}

type CommentLocation = { id: string; series: { slug: string }; chapter: { externalId: string } | null };

function commentUrl({ id, series, chapter }: CommentLocation) {
  const path = chapter ? `/capitulo/${encodeURIComponent(chapter.externalId)}` : "";
  return `/series/${series.slug}${path}#comentario-${id}`;
}

// El extracto no destapa spoilers: en el panel no hay cómo pulsarlos.
const excerptOf = (body: string) => [...plainComment(body)].slice(0, 120).join("");

/**
 * Push de las Notificaciones recién creadas (#83), solo a quien lo activó y
 * solo si la campana también la mostraría. Las Reacciones no crean ninguna.
 */
export async function pushNotifications(userIds: string[], commentId: string) {
  const push = createPushSender();
  const log = (event: Record<string, unknown>) => console.error(JSON.stringify(event));
  for (const userId of userIds) {
    const row = await prisma.notification.findFirst({
      where: { AND: [await listableWhere(userId), { commentId, user: { commentPush: true } }] },
      select: {
        type: true,
        actor: { select: { username: true } },
        // Sin el texto del Comentario: el dispositivo puede haber cambiado de manos sin darse de baja.
        user: { select: { pushSubscriptions: { select: { endpoint: true, p256dh: true, auth: true } } } },
        comment: {
          select: { id: true, series: { select: { slug: true } }, chapter: { select: { externalId: true } } },
        },
      },
    });
    if (!row) continue;
    const payload = {
      title: `@${row.actor?.username} ${row.type === "REPLY" ? "te respondió" : "te mencionó"}`,
      body: "Toca para leerlo en Suki.",
      url: commentUrl(row.comment),
      tag: `c-${row.comment.id}`,
    };
    for (const subscription of row.user.pushSubscriptions) await sendPush(prisma, push, subscription, payload, log);
  }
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
      items: page.map(({ comment, ...row }) => ({ ...row, url: commentUrl(comment), excerpt: excerptOf(comment.body) })),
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
