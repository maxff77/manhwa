import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/session";

/** Crea una Colección vacía (#45). Sin sesión → 401 JSON. */
export async function POST(request: Request) {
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

  const userId = session.user.id;
  // Tope de 20 Colecciones por Usuario (collections.md §Modelo).
  if ((await prisma.collection.count({ where: { userId } })) >= 20) {
    return NextResponse.json(
      { error: "Has alcanzado el tope de 20 Colecciones" },
      { status: 409 },
    );
  }

  // Único por Usuario comparando exacto (@@unique([userId, name])); «Isekai» e «isekai» conviven.
  const existing = await prisma.collection.findUnique({
    where: { userId_name: { userId: session.user.id, name } },
    select: { id: true },
  });
  if (existing) {
    return NextResponse.json({ error: "Ya tienes una Colección con ese nombre" }, { status: 409 });
  }

  const collection = await prisma.collection.create({
    data: { userId: session.user.id, name },
    select: { id: true, name: true },
  });
  return NextResponse.json(collection, { status: 201 });
}
