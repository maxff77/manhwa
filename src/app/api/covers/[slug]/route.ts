import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";
import { streamImage } from "@/lib/image-url";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

/**
 * Portadas desde nuestro dominio (#61). Pública: busca la Serie SOLO por slug (las
 * portadas no tienen fila propia) y reenvía la portada de origen en streaming,
 * igual que las Páginas. No acepta URLs como parámetro.
 */
export async function GET(_request: Request, { params }: Params) {
  const { slug } = await params;
  const serie = await prisma.series.findUnique({
    where: { slug },
    select: { coverSourceUrl: true },
  });
  if (!serie?.coverSourceUrl) {
    return NextResponse.json({ error: "Portada inexistente" }, { status: 404 });
  }
  return streamImage(serie.coverSourceUrl, "portada");
}
