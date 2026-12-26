import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";
import { logImageFailure } from "@/lib/image-url";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ pageId: string }> };

/**
 * Proxy de solo streaming para Descargas (#34, offline-pwa.md). Busca la Página
 * SOLO por id y reenvía los bytes del origen: la respuesta es del mismo origen,
 * así el service worker la guarda con su tamaño real y sin el padding de cuota
 * que Chrome cobra por una respuesta opaca. No acepta URLs como parámetro (no
 * es un proxy abierto) y no cachea en servidor.
 */
export async function GET(_request: Request, { params }: Params) {
  if (!(await getSession())) {
    return NextResponse.json({ error: "Necesitas sesión para descargar" }, { status: 401 });
  }
  const { pageId } = await params;
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: { sourceUrl: true },
  });
  if (!page) {
    return NextResponse.json({ error: "Página inexistente" }, { status: 404 });
  }
  // Solo streaming (offline-pwa.md): el cuerpo del origen se reenvía tal cual,
  // sin bufferizar la Página en memoria del servidor. El tamaño real lo mide el
  // cliente del cuerpo guardado: Next sirve esto chunked y descarta
  // Content-Length (medido en tests/offline-pages.spec.ts).
  const upstream = await fetch(page.sourceUrl, { cache: "no-store" }).catch((error: Error) => error);
  if (upstream instanceof Error || !upstream.ok || !upstream.body) {
    logImageFailure(page.sourceUrl, upstream);
    return NextResponse.json({ error: "La Fuente no entregó la Página" }, { status: 502 });
  }
  return new Response(upstream.body, {
    headers: {
      "Content-Type": upstream.headers.get("content-type") ?? "application/octet-stream",
      "Cache-Control": "no-store",
    },
  });
}
