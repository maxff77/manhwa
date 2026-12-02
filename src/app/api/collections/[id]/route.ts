import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/session";

type Params = { params: Promise<{ id: string }> };

/** Renombra una Colección (#45). Ajena o inexistente → 404, nunca revela que existe. */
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
  const name = (body as Record<string, unknown>).name;
  // El nombre va tal cual lo escribe el Usuario: no se recorta ni se normaliza.
  if (typeof name !== "string" || name.trim().length === 0 || name.length > 60) {
    return NextResponse.json({ error: "nombre de 1 a 60 caracteres" }, { status: 400 });
  }

  const { id } = await params;
  const userId = session.user.id;
  const own = await prisma.collection.findFirst({ where: { id, userId }, select: { id: true } });
  if (!own) {
    return NextResponse.json({ error: "Colección inexistente" }, { status: 404 });
  }

  const duplicate = await prisma.collection.findUnique({
    where: { userId_name: { userId, name } },
    select: { id: true },
  });
  if (duplicate && duplicate.id !== id) {
    return NextResponse.json({ error: "Ya tienes una Colección con ese nombre" }, { status: 409 });
  }

  const collection = await prisma.collection.update({
    where: { id },
    data: { name },
    select: { id: true, name: true },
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
