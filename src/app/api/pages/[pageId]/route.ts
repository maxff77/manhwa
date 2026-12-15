import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";
import { streamImage } from "@/lib/image-url";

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
  return streamImage(page.sourceUrl, "Página");
}
