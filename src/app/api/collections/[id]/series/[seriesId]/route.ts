import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/session";

type Params = { params: Promise<{ id: string; seriesId: string }> };

/** Añade la Serie al final (#45). Idempotente: si ya estaba, ni posición ni fecha cambian. */
export async function POST(_request: Request, { params }: Params) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "sesión requerida" }, { status: 401 });
  }
  const { id, seriesId } = await params;
  const userId = session.user.id;
  const own = await prisma.collection.findFirst({ where: { id, userId }, select: { id: true } });
  if (!own) {
    return NextResponse.json({ error: "Colección inexistente" }, { status: 404 });
  }

  const existing = await prisma.collectionSeries.findUnique({
    where: { collectionId_seriesId: { collectionId: id, seriesId } },
    select: { position: true },
  });
  if (existing) {
    return new NextResponse(null, { status: 204 });
  }

  const serie = await prisma.series.findUnique({ where: { id: seriesId }, select: { id: true } });
  if (!serie) {
    return NextResponse.json({ error: "Serie inexistente" }, { status: 404 });
  }

  const count = await prisma.collectionSeries.count({ where: { collectionId: id } });
  if (count >= 100) {
    return NextResponse.json(
      { error: "Has alcanzado el tope de 100 Series por Colección" },
      { status: 409 },
    );
  }

  await prisma.collectionSeries.create({
    data: { collectionId: id, seriesId, position: count + 1 },
  });
  return new NextResponse(null, { status: 204 });
}

/** Quita la Serie y compacta posiciones 1..N en la misma transacción (#45). Idempotente. */
export async function DELETE(_request: Request, { params }: Params) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "sesión requerida" }, { status: 401 });
  }
  const { id, seriesId } = await params;
  const own = await prisma.collection.findFirst({
    where: { id, userId: session.user.id },
    select: { id: true },
  });
  if (!own) {
    return NextResponse.json({ error: "Colección inexistente" }, { status: 404 });
  }

  await prisma.$transaction(async (tx) => {
    const removed = await tx.collectionSeries.deleteMany({ where: { collectionId: id, seriesId } });
    if (removed.count === 0) return;
    const rest = await tx.collectionSeries.findMany({
      where: { collectionId: id },
      orderBy: { position: "asc" },
      select: { seriesId: true },
    });
    // ponytail: renumeración en dos pasos para no chocar con @@unique([collectionId, position]).
    for (const [index, row] of rest.entries()) {
      await tx.collectionSeries.update({
        where: { collectionId_seriesId: { collectionId: id, seriesId: row.seriesId } },
        data: { position: -(index + 1) },
      });
    }
    for (const [index, row] of rest.entries()) {
      await tx.collectionSeries.update({
        where: { collectionId_seriesId: { collectionId: id, seriesId: row.seriesId } },
        data: { position: index + 1 },
      });
    }
  });
  return new NextResponse(null, { status: 204 });
}
