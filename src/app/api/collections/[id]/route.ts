import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/session";

type Params = { params: Promise<{ id: string }> };

/**
 * Renombra, reemplaza la pertenencia ordenada y/o activa el enlace público
 * de una Colección (#45, #47, #48).
 * `seriesIds` reemplaza la pertenencia completa: omitir un id lo quita.
 * Última escritura gana, sin versión. Ajena o inexistente → 404.
 */
export async function PATCH(request: Request, { params }: Params) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "sesión requerida" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: "cuerpo inválido" }, { status: 400 });
  }
  const record = body as Record<string, unknown>;
  const name = record.name;
  const seriesIds = record.seriesIds;
  const shared = record.shared;
  if (name === undefined && seriesIds === undefined && shared === undefined) {
    return NextResponse.json({ error: "nada que actualizar" }, { status: 400 });
  }
  if (shared !== undefined && typeof shared !== "boolean") {
    return NextResponse.json({ error: "shared debe ser booleano" }, { status: 400 });
  }
  // El nombre va tal cual lo escribe el Usuario: no se recorta ni se normaliza.
  if (
    name !== undefined &&
    (typeof name !== "string" || name.trim().length === 0 || name.length > 60)
  ) {
    return NextResponse.json({ error: "nombre de 1 a 60 caracteres" }, { status: 400 });
  }
  if (
    seriesIds !== undefined &&
    (!Array.isArray(seriesIds) || seriesIds.some((item) => typeof item !== "string"))
  ) {
    return NextResponse.json({ error: "seriesIds debe ser una lista de ids" }, { status: 400 });
  }

  const { id } = await params;
  const userId = session.user.id;
  const own = await prisma.collection.findFirst({ where: { id, userId }, select: { id: true } });
  if (!own) {
    return NextResponse.json({ error: "Colección inexistente" }, { status: 404 });
  }

  if (name !== undefined) {
    const duplicate = await prisma.collection.findUnique({
      where: { userId_name: { userId, name: name as string } },
      select: { id: true },
    });
    if (duplicate && duplicate.id !== id) {
      return NextResponse.json({ error: "Ya tienes una Colección con ese nombre" }, { status: 409 });
    }
  }

  if (seriesIds !== undefined) {
    const ids = seriesIds as string[];
    if (new Set(ids).size !== ids.length) {
      return NextResponse.json({ error: "seriesIds repetidos" }, { status: 400 });
    }
    // Solo ids que ya pertenecen a esta Colección: el contrato es reordenar,
    // no añadir por aquí (añadir va por su ruta propia).
    const current = await prisma.collectionSeries.findMany({
      where: { collectionId: id },
      select: { seriesId: true, addedAt: true },
    });
    const owned = new Map(current.map((row) => [row.seriesId, row.addedAt]));
    if (ids.some((seriesId) => !owned.has(seriesId))) {
      return NextResponse.json({ error: "Serie ajena a la Colección" }, { status: 400 });
    }
    await prisma.$transaction(async (tx) => {
      // ponytail: reemplazo completo en dos pasos; con tope de 100 Series basta.
      // `addedAt` se conserva: reordenar mueve el puesto, no reinicia la fecha
      // en que la Serie entró a la Colección.
      await tx.collectionSeries.deleteMany({ where: { collectionId: id } });
      if (ids.length > 0) {
        await tx.collectionSeries.createMany({
          data: ids.map((seriesId, index) => ({
            collectionId: id,
            seriesId,
            position: index + 1,
            addedAt: owned.get(seriesId),
          })),
        });
      }
    });
  }

  // #48: activar genera un identificador opaco nuevo; desactivar lo vacía.
  // Reactivar nunca devuelve el anterior: el enlace filtrado no resucita.
  const shareId = shared === undefined ? undefined : shared ? randomBytes(16).toString("base64url") : null;

  const collection = await prisma.collection.update({
    where: { id },
    data: {
      ...(name !== undefined ? { name: name as string } : {}),
      ...(shareId !== undefined ? { shareId } : {}),
    },
    select: { id: true, name: true, shareId: true },
  });
  return NextResponse.json(collection);
}

/** Borra la Colección y su pertenencia; las Series no se tocan (#45). Ajena → 404. */
export async function DELETE(_request: Request, { params }: Params) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "sesión requerida" }, { status: 401 });
  }
  const { id } = await params;
  // Una Colección ajena responde 404 igual que si no existiera: no revela el id.
  const removed = await prisma.collection.deleteMany({ where: { id, userId: session.user.id } });
  if (removed.count === 0) {
    return NextResponse.json({ error: "Colección inexistente" }, { status: 404 });
  }
  return new NextResponse(null, { status: 204 });
}
