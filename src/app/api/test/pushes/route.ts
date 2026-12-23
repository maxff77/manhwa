import { NextResponse } from "next/server";

import { sentPushes } from "@/lib/push";

export const dynamic = "force-dynamic";

const unavailable = () => NextResponse.json({ error: "no disponible" }, { status: 404 });

/** Envíos del emisor falso para la suite. Solo existe con `PUSH_SENDER=fake`. */
export async function GET() {
  if (process.env.PUSH_SENDER !== "fake") return unavailable();
  return NextResponse.json({ pushes: sentPushes });
}

export async function DELETE() {
  if (process.env.PUSH_SENDER !== "fake") return unavailable();
  sentPushes.length = 0;
  return NextResponse.json({ ok: true });
}
