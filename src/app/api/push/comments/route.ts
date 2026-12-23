import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";
import { getSession } from "@/lib/session";

/** Interruptor del push de Respuestas y Menciones (#83). */
export async function PUT(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "sesión requerida" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { enabled?: unknown } | null;
  if (typeof body?.enabled !== "boolean") {
    return NextResponse.json({ error: "enabled debe ser booleano" }, { status: 400 });
  }
  await prisma.user.update({ where: { id: session.user.id }, data: { commentPush: body.enabled } });
  return new NextResponse(null, { status: 204 });
}
