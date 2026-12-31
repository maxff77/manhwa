import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";
import { getSession } from "@/lib/session";

const MAX_BODY_BYTES = 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Progreso (#29): guarda la Página actual del Usuario para una Serie.
 * - Sin sesión → 401 JSON.
 * - Valida que el Capítulo pertenece a la Serie.
 * - Última escritura gana (upsert por `(userId, seriesId)`).
 * - Responde 204 sin cuerpo.
 */
export async function PUT(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "sesión requerida" }, { status: 401 });
  }

  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "payload demasiado grande" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  if (!isRecord(body)) {
    return NextResponse.json({ error: "cuerpo inválido" }, { status: 400 });
  }

  const { chapterId, page } = body;
  if (typeof chapterId !== "string" || chapterId.length === 0) {
    return NextResponse.json({ error: "chapterId requerido" }, { status: 400 });
  }
  if (typeof page !== "number" || !Number.isInteger(page) || page < 0) {
    return NextResponse.json({ error: "page debe ser entero ≥ 0" }, { status: 400 });
  }

  const { slug } = await params;
  const serie = await prisma.series.findUnique({ where: { slug }, select: { id: true } });
  if (!serie) {
    return NextResponse.json({ error: "Serie inexistente" }, { status: 404 });
  }

  const chapter = await prisma.chapter.findUnique({
    where: { id: chapterId },
    select: { seriesId: true },
  });
  if (!chapter || chapter.seriesId !== serie.id) {
    return NextResponse.json({ error: "Capítulo no pertenece a la Serie" }, { status: 400 });
  }

  // ponytail: upsert simple; última escritura gana, sin historial. Las marcas de Leído viven aparte (#41).
  await prisma.progress.upsert({
    where: { userId_seriesId: { userId: session.user.id, seriesId: serie.id } },
    create: {
      userId: session.user.id,
      seriesId: serie.id,
      chapterId,
      page,
    },
    update: { chapterId, page },
  });

  return new NextResponse(null, { status: 204 });
}

/**
 * Progreso guardado del Usuario para esta Serie (#29). El lector lo usa para
 * retomar la Página en otro dispositivo; el offset exacto vive solo en el
 * IndexedDB local. `read` lleva los `externalId` de los Capítulos Leídos de
 * la Serie (#42), en orden de Capítulo. Sin sesión → 401 JSON.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "sesión requerida" }, { status: 401 });
  }
  const { slug } = await params;
  const [progress, read] = await Promise.all([
    prisma.progress.findFirst({
      where: { userId: session.user.id, series: { slug } },
      select: { page: true, chapter: { select: { externalId: true, number: true } } },
    }),
    prisma.chapterRead.findMany({
      where: { userId: session.user.id, chapter: { series: { slug } } },
      orderBy: { chapter: { number: "asc" } },
      select: { chapter: { select: { externalId: true } } },
    }),
  ]);
  return NextResponse.json(
    {
      progress: progress ? { externalId: progress.chapter.externalId, page: progress.page } : null,
      read: read.map((row) => row.chapter.externalId),
    },
    {
      headers: {
        "Cache-Control": "no-store",
        // Número del Capítulo del Progreso (#112): Descargas puede no tenerlo guardado.
        ...(progress ? { "Progress-Number": String(progress.chapter.number) } : {}),
      },
    },
  );
}
