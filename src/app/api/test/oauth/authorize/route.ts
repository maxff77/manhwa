import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Pantalla de autorización del proveedor falso (#27): redirige de inmediato
 * al callback real de Better Auth con un código y el mismo `state` recibido,
 * como haría Google o Discord tras el consentimiento. Solo existe con
 * `OAUTH_PROVIDER=fake`.
 */
export async function GET(request: Request) {
  if (process.env.OAUTH_PROVIDER !== "fake") {
    return NextResponse.json({ error: "no disponible" }, { status: 404 });
  }
  const url = new URL(request.url);
  const redirectURI = url.searchParams.get("redirect_uri");
  const state = url.searchParams.get("state");
  if (!redirectURI || !state) {
    return NextResponse.json({ error: "faltan redirect_uri o state" }, { status: 400 });
  }
  const callback = new URL(redirectURI);
  // El código es opaco para Better Auth: el proveedor falso lo resuelve en
  // getToken/getUserInfo, así que basta con que sea único por intento.
  callback.searchParams.set("code", `fake-code-${crypto.randomUUID()}`);
  callback.searchParams.set("state", state);
  return NextResponse.redirect(callback, 302);
}
