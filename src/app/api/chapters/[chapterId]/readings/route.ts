import { chapterThread } from "@/lib/comments";
import { prisma } from "@/lib/db";

type Params = { params: Promise<{ chapterId: string }> };

/** Suma una Lectura a la Serie del Capítulo (#92). Pública; no guarda nada de quien la pide. */
export async function POST(_request: Request, { params }: Params) {
  // `chapterThread` ya descarta los Capítulos inexistentes y las Series retiradas.
  const chapter = await chapterThread((await params).chapterId);
  if (!chapter) return new Response(null, { status: 404 });
  await prisma.$executeRaw`
    INSERT INTO series_readings ("seriesId", day) VALUES (${chapter.seriesId}, (now() AT TIME ZONE 'utc')::date)
    ON CONFLICT ("seriesId", day) DO UPDATE SET count = series_readings.count + 1`;
  return new Response(null, { status: 204 });
}
