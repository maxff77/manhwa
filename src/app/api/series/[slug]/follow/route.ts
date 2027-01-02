import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";
import { getSession } from "@/lib/session";

type Params = { params: Promise<{ slug: string }> };

/**
 * Seguimiento (#30). Sin sesión validada en el servidor responde 401 JSON,
 * nunca un redirect. `alerts` es opcional: default true al crear, sin cambios
 * si se omite al actualizar (v1.md §Biblioteca).
 */
export async function PUT(request: Request, { params }: Params) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "sesión requerida" }, { status: 401 });
  }
  let alerts: boolean | undefined;
  const raw = await request.text();
  if (raw.trim() !== "") {
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
    }
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "cuerpo inválido" }, { status: 400 });
    }
    const value = (body as Record<string, unknown>).alerts;
    if (value !== undefined && typeof value !== "boolean") {
      return NextResponse.json({ error: "alerts debe ser booleano" }, { status: 400 });
    }
    alerts = value;
  }
  const { slug } = await params;
  const serie = await prisma.series.findUnique({ where: { slug }, select: { id: true } });
  if (!serie) {
    return NextResponse.json({ error: "Serie inexistente" }, { status: 404 });
  }
  const userId = session.user.id;
  const existing = await prisma.follow.findUnique({
    where: { userId_seriesId: { userId, seriesId: serie.id } },
    select: { id: true },
  });
  await prisma.follow.upsert({
    where: { userId_seriesId: { userId, seriesId: serie.id } },
    create: { userId, seriesId: serie.id, ...(alerts === undefined ? {} : { alerts }) },
    update: alerts === undefined ? {} : { alerts },
  });
  // alerts.md: al CREAR con alertas, la primera revisión de la Fuente es
  // inmediata. Actualizar no reprograma: el poller ya tiene su cadencia.
  if (!existing && alerts !== false) {
    await prisma.seriesSource.updateMany({
      where: { seriesId: serie.id },
      data: { nextCheckAt: new Date() },
    });
  }
  // Una pestaña vieja repite el PUT: solo el que crea cuenta como Seguimiento (#117).
  return new NextResponse(null, { status: 204, headers: existing ? {} : { "Follow-Created": "1" } });
}

/** Deja de seguir la Serie (#30). Idempotente; no toca el estado de sondeo. */
export async function DELETE(_request: Request, { params }: Params) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "sesión requerida" }, { status: 401 });
  }
  const { slug } = await params;
  const serie = await prisma.series.findUnique({ where: { slug }, select: { id: true } });
  if (!serie) {
    return NextResponse.json({ error: "Serie inexistente" }, { status: 404 });
  }
  await prisma.follow.deleteMany({
    where: { userId: session.user.id, seriesId: serie.id },
  });
  return new NextResponse(null, { status: 204 });
}
