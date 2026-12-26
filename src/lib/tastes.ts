import { prisma } from "@/lib/db";
import { ownCovers } from "@/lib/image-url";
import { KNOWN_SERIES } from "@/lib/known-series";

/** El Usuario aún no respondió ni saltó el paso de gustos (#91). */
export async function pendingTastes(userId: string): Promise<boolean> {
  return (await prisma.user.count({ where: { id: userId, tastesAt: null } })) > 0;
}

/** Lo que se puede elegir: las Series conocidas del Catálogo y sus géneros. */
export async function tasteOptions() {
  const [rows, genres] = await Promise.all([
    prisma.series.findMany({
      where: { slug: { in: KNOWN_SERIES }, deletedAt: null, erotic: false },
      select: { id: true, slug: true, title: true, coverSourceUrl: true },
    }),
    prisma.$queryRaw<Array<{ genre: string }>>`
      SELECT DISTINCT unnest("genres") AS genre FROM "series"
      WHERE "deletedAt" IS NULL AND NOT "erotic" ORDER BY genre
    `,
  ]);
  // En el orden de la lista, que va de más a menos conocida.
  rows.sort((a, b) => KNOWN_SERIES.indexOf(a.slug) - KNOWN_SERIES.indexOf(b.slug));
  return {
    series: ownCovers(rows.map(({ coverSourceUrl, ...row }) => ({ ...row, coverUrl: coverSourceUrl }))),
    genres: genres.map((row) => row.genre).filter((genre) => genre.toLowerCase() !== "otros"),
  };
}

/** Guarda la respuesta, vacía si se saltó. Solo cuenta la primera. */
export async function saveTastes(userId: string, slugs: unknown[], genres: unknown[]) {
  // Lo que llega del formulario solo vale si está entre lo ofrecido.
  const options = await tasteOptions();
  const series = options.series.filter((serie) => slugs.includes(serie.slug));
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.user.updateMany({
      where: { id: userId, tastesAt: null },
      data: { tastesAt: new Date(), tasteGenres: options.genres.filter((genre) => genres.includes(genre)) },
    });
    if (count) await tx.tasteSeries.createMany({ data: series.map(({ id }) => ({ userId, seriesId: id })) });
  });
}
