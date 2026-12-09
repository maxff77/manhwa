import { NextResponse } from "next/server";

/**
 * Clave pública VAPID para suscribirse (#33).
 *
 * Se sirve en tiempo de ejecución, no horneada en el bundle: `NEXT_PUBLIC_*`
 * se resuelve al construir, así que un build sin la clave dejaba al cliente
 * con «no-key» para siempre aunque el `.env` del servidor la tuviera. La
 * clave pública es pública por diseño (viaja en cada suscripción); la privada
 * nunca sale de aquí.
 */
export function GET() {
  // Una sola fuente: la misma variable que usa el emisor del job. Un
  // fallback a NEXT_PUBLIC_* permitiría servir una clave distinta de la
  // que firma los envíos, y el navegador se suscribiría a un par inútil.
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  if (!publicKey) {
    return NextResponse.json({ error: "Alertas sin configurar" }, { status: 503 });
  }
  return NextResponse.json(
    { publicKey },
    { headers: { "Cache-Control": "public, max-age=3600" } },
  );
}
