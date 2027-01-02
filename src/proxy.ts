import { NextResponse } from "next/server";

import { umamiConfig } from "@/lib/analytics";

// La CSP va aquí y no en next.config.ts: allí queda fijada al construir (#116).
export function proxy() {
  const umami = umamiConfig();
  const umamiSource = umami ? ` ${umami.origin}` : "";
  const response = NextResponse.next();
  response.headers.set(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      // Todas las imágenes salen de nuestro origen (#59): si algo apunta al dominio
      // de la Fuente, el navegador lo bloquea.
      "img-src 'self' data: blob:",
      `script-src 'self' 'unsafe-inline' 'unsafe-eval'${umamiSource}`,
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self' data:",
      `connect-src 'self' ws: wss:${umamiSource}`,
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  );
  return response;
}

// Sin /api: el proxy retiene el cuerpo de las subidas y ahí no hay documentos.
export const config = { matcher: "/((?!api/).*)" };
