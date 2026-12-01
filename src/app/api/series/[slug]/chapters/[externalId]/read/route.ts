import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";
import { getSession } from "@/lib/session";

type Params = { params: Promise<{ slug: string; externalId: string }> };

/** Usuario y Capítulo de la petición, o la respuesta de error JSON. */
async function findUserChapter({ params }: Params) {
  const session = await getSession();
  if (!session) {
    return { error: NextResponse.json({ error: "sesión requerida" }, { status: 401 }) };
  }
  const { slug, externalId } = await params;
  const serie = await prisma.series.findUnique({ where: { slug }, select: { id: true } });
  if (!serie) {
    return { error: NextResponse.json({ error: "Serie inexistente" }, { status: 404 }) };
  }
  // ponytail: por (Serie, externalId) sin mirar la Fuente: hoy cada Serie tiene una sola.
  const chapter = await prisma.chapter.findFirst({
    where: { seriesId: serie.id, externalId },
    select: { id: true, seriesId: true, number: true },
  });
  if (!chapter) {
    return {
      error: NextResponse.json({ error: "Capítulo no pertenece a la Serie" }, { status: 404 }),
    };
  }
  return { userId: session.user.id, chapter };
}

/**
 * Marca el Capítulo como Leído (#41). Con `?previous=1` marca en cambio los
 * Capítulos de la Serie con número menor, no el elegido. Idempotente; 204.
 */
export async function PUT(request: Request, ctx: Params) {
  const target = await findUserChapter(ctx);
  if (target.error) return target.error;
  const { userId, chapter } = target;
  const chapters =
    new URL(request.url).searchParams.get("previous") === "1"
      ? await prisma.chapter.findMany({
          where: { seriesId: chapter.seriesId, number: { lt: chapter.number } },
          select: { id: true },
        })
      : [chapter];
  await prisma.chapterRead.createMany({
    data: chapters.map(({ id }) => ({ userId, chapterId: id })),
    skipDuplicates: true,
  });
  return new NextResponse(null, { status: 204 });
}

/** Desmarca el Capítulo (#41). Idempotente; 204. */
export async function DELETE(_request: Request, ctx: Params) {
  const target = await findUserChapter(ctx);
  if (target.error) return target.error;
  await prisma.chapterRead.deleteMany({
    where: { userId: target.userId, chapterId: target.chapter.id },
  });
  return new NextResponse(null, { status: 204 });
}
