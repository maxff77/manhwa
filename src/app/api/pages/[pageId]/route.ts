import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ pageId: string }> };

/**
 * Páginas del lector desde nuestro dominio (#60). Pública (sin sesión): busca la
 * Página SOLO por id y reenvía el cuerpo del origen en streaming, sin guardarlo
 * ni bufferizarlo. No acepta URLs como parámetro (no es un proxy abierto). La
 * caché larga es del navegador; el servidor no cachea. Las Descargas siguen por
 * /api/offline/pages/<pageId>.
 */
export async function GET(_request: Request, { params }: Params) {
  const { pageId } = await params;
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: { sourceUrl: true },
  });
  if (!page) {
    return NextResponse.json({ error: "Página inexistente" }, { status: 404 });
  }
  const upstream = await fetch(page.sourceUrl, {
    cache: "no-store",
    // Ruta pública: sin tope, una Fuente lenta dejaría conexiones abiertas.
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!upstream?.ok || !upstream.body) {
    return NextResponse.json({ error: "La Fuente no entregó la Página" }, { status: 502 });
  }
  return new Response(upstream.body, {
    headers: {
      "Content-Type": upstream.headers.get("content-type") ?? "application/octet-stream",
      // El id se conserva al re-sincronizar (upsert por posición: solo cambia sourceUrl), así que no es immutable y la vida es acotada: una imagen cambiada se refresca en 30 días.
      "Cache-Control": "public, max-age=2592000",
    },
  });
}
