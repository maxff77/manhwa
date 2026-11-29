import { NextResponse } from "next/server";

import { fakeProfiles, type FakeOAuthProfile } from "@/lib/oauth-fake";

export const dynamic = "force-dynamic";

/**
 * Fija el perfil que devolverá el proveedor falso (#27). Solo existe con
 * `OAUTH_PROVIDER=fake`; sin esa variable responde 404 y no revela nada.
 */
export async function POST(request: Request) {
  if (process.env.OAUTH_PROVIDER !== "fake") {
    return NextResponse.json({ error: "no disponible" }, { status: 404 });
  }
  const profile = (await request.json()) as FakeOAuthProfile;
  if (
    (profile.provider !== "google" && profile.provider !== "discord") ||
    typeof profile.sub !== "string" ||
    typeof profile.emailVerified !== "boolean"
  ) {
    return NextResponse.json({ error: "perfil inválido" }, { status: 400 });
  }
  fakeProfiles.set(profile.provider, profile);
  return NextResponse.json({ ok: true });
}

export async function DELETE() {
  if (process.env.OAUTH_PROVIDER !== "fake") {
    return NextResponse.json({ error: "no disponible" }, { status: 404 });
  }
  fakeProfiles.clear();
  return NextResponse.json({ ok: true });
}
