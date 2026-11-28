import { NextResponse } from "next/server";

import { sentEmails } from "@/lib/email";

export const dynamic = "force-dynamic";

/**
 * Bandeja del emisor falso para la suite (#26). Solo existe con
 * `EMAIL_SENDER=fake`; sin esa variable responde 404 y no revela nada.
 */
export async function GET() {
  if (process.env.EMAIL_SENDER !== "fake") {
    return NextResponse.json({ error: "no disponible" }, { status: 404 });
  }
  return NextResponse.json({ emails: sentEmails });
}

export async function DELETE() {
  if (process.env.EMAIL_SENDER !== "fake") {
    return NextResponse.json({ error: "no disponible" }, { status: 404 });
  }
  sentEmails.length = 0;
  return NextResponse.json({ ok: true });
}
