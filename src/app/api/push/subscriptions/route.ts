import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/session";

/** Cuerpo JSON ya validado como objeto, o la respuesta 400 que lo rechaza. */
type Body = { ok: true; value: Record<string, unknown> } | { ok: false; error: NextResponse };

const bad = (error: string): Body => ({
  ok: false,
  error: NextResponse.json({ error }, { status: 400 }),
});

async function readBody(request: Request): Promise<Body> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return bad("JSON inválido");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return bad("cuerpo inválido");
  }
  return { ok: true, value: body as Record<string, unknown> };
}

/**
 * Suscripción Web Push del dispositivo (#33). El endpoint lo genera el
 * navegador y es único: el mismo dispositivo cambia de Usuario al iniciar
 * sesión, así que el alta es un upsert por endpoint (alerts.md).
 */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "sesión requerida" }, { status: 401 });
  }
  const body = await readBody(request);
  if (!body.ok) return body.error;
  const { endpoint, keys } = body.value;
  const k = keys as Record<string, unknown> | undefined;
  if (
    typeof endpoint !== "string" ||
    !endpoint.startsWith("https://") ||
    typeof k?.p256dh !== "string" ||
    typeof k?.auth !== "string"
  ) {
    return NextResponse.json({ error: "suscripción inválida" }, { status: 400 });
  }
  await prisma.pushSubscription.upsert({
    where: { endpoint },
    create: {
      userId: session.user.id,
      endpoint,
      p256dh: k.p256dh,
      auth: k.auth,
      userAgent: request.headers.get("user-agent"),
    },
    update: {
      userId: session.user.id,
      p256dh: k.p256dh,
      auth: k.auth,
      failures: 0,
    },
  });
  return new NextResponse(null, { status: 204 });
}

/** Baja de la suscripción. Idempotente; solo la del propio Usuario. */
export async function DELETE(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "sesión requerida" }, { status: 401 });
  }
  const body = await readBody(request);
  if (!body.ok) return body.error;
  const { endpoint } = body.value;
  if (typeof endpoint !== "string") {
    return NextResponse.json({ error: "endpoint requerido" }, { status: 400 });
  }
  await prisma.pushSubscription.deleteMany({
    where: { endpoint, userId: session.user.id },
  });
  return new NextResponse(null, { status: 204 });
}
