import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Series con lectura reciente que cubre la Precarga automática (offline-pwa.md). */
const RECENT_SERIES = 5;

/**
 * Precarga automática (#35): por cada Serie con lectura reciente, el próximo
 * Capítulo no Leído después del que el Usuario tiene en Progreso. Uno por Serie.
 * Sin sesión → 401 JSON. Solo dice QUÉ toca; descargar es del cliente.
 */
export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "sesión requerida" }, { status: 401 });
  }
  const userId = session.user.id;
  const recent = await prisma.progress.findMany({
    where: { userId, series: { deletedAt: null } },
    orderBy: { updatedAt: "desc" },
    take: RECENT_SERIES,
    select: {
      series: { select: { id: true, slug: true } },
      chapter: { select: { number: true, sourceId: true } },
    },
  });
  const found = await Promise.all(
    recent.map(async ({ series, chapter }) => {
      const next = await prisma.chapter.findFirst({
        where: {
          seriesId: series.id,
          sourceId: chapter.sourceId,
          number: { gt: chapter.number },
          reads: { none: { userId } },
        },
        orderBy: { number: "asc" },
        select: { externalId: true },
      });
      return next ? { slug: series.slug, externalId: next.externalId } : null;
    }),
  );
  return NextResponse.json(
    { chapters: found.filter((c) => c !== null) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
