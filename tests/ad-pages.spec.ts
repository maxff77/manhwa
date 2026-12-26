import { prisma } from "../src/lib/db";
import { lastEmailTo, linkFrom, signUp, skipTastes } from "./support/auth";
import { expect, test } from "./support/db";
import { startImageFixture } from "./support/images";
import { seedSeries } from "./support/seed";

/** Capítulo de 30 imágenes con las dos primeras ocultas (#85). */
async function serieConPublicidad(origin: (path: string) => string) {
  const serie = await seedSeries();
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.seriesSource.create({ data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" } });
  const chapter = await prisma.chapter.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "capitulo-1", number: 1 },
  });
  await prisma.page.createMany({
    data: Array.from({ length: 30 }, (_, position) => ({
      chapterId: chapter.id,
      position,
      hidden: position < 2,
      sourceUrl: origin(`/p/${position}.png`),
    })),
  });
  return { serie, chapter };
}

test("al abrir un Capítulo la publicidad horizontal del inicio no aparece", async ({ page }) => {
  // Puerto fijo: es el que nombra fake-fixtures.json.
  const images = await startImageFixture(3199);
  try {
    const serie = await seedSeries();
    const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
    await prisma.seriesSource.create({ data: { seriesId: serie.id, sourceId: source.id, externalId: "publicidad" } });
    await prisma.chapter.create({
      data: { seriesId: serie.id, sourceId: source.id, externalId: "capitulo-1", number: 1 },
    });

    await page.goto(`/series/${serie.slug}/capitulo/capitulo-1`);
    await expect(page.getByTestId("lector-posicion")).toContainText("1/2");
    await expect(page.getByTestId("pagina-0")).toHaveCount(0);
    await expect(page.getByTestId("pagina-1")).toBeAttached();
    await expect(page.getByTestId("pagina-2")).toBeAttached();
  } finally {
    await images.close();
  }
});

test("con Páginas ocultas el Progreso lleva a la misma Página y no se cuentan", async ({ page }) => {
  const images = await startImageFixture();
  try {
    const input = { email: "ana@example.com", password: "una-clave-larga-123", username: "ana_lectora" };
    expect((await signUp(page.request, input)).status()).toBe(200);
    await skipTastes(input.email);
    await page.goto(linkFrom(await lastEmailTo(page.request, input.email)));
    const user = await prisma.user.findUniqueOrThrow({ where: { email: input.email } });
    const { serie, chapter } = await serieConPublicidad(images.url);
    // Progreso guardado antes de ocultar: la imagen en la posición 12.
    await prisma.progress.create({
      data: { userId: user.id, seriesId: serie.id, chapterId: chapter.id, page: 12 },
    });

    // La Descarga sale de este manifiesto: sin las ocultas.
    const manifest = await (await page.request.get(`/api/series/${serie.slug}/chapters/capitulo-1/pages`)).json();
    expect(manifest.pages).toHaveLength(28);

    await page.goto("/");
    await expect(
      page.getByTestId(`continuar-${serie.slug}`).getByRole("progressbar"),
    ).toHaveAttribute("aria-valuetext", "Página 11 de 28");

    await page.goto(`/series/${serie.slug}/capitulo/capitulo-1`);
    await expect(page.getByTestId("lector-posicion")).toContainText("11/28");
    await expect(page.getByTestId("pagina-12").locator("img")).toHaveAttribute("alt", "Página 11");
    await expect(page.getByTestId("pagina-12")).toBeInViewport();

    await page.getByTestId("pagina-20").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("lector-posicion")).toContainText("19/28");
    await expect
      .poll(async () => (await prisma.progress.findFirstOrThrow({ where: { userId: user.id } })).page)
      .toBe(20);
  } finally {
    await images.close();
  }
});
