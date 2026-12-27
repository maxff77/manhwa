import type { Page } from "@playwright/test";

import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { lastEmailTo, linkFrom, signUp, skipTastes } from "./support/auth";
import { seedSeries } from "./support/seed";
import { startImageFixture, type ImageFixture } from "./support/images";

let images: ImageFixture;
test.beforeAll(async () => {
  images = await startImageFixture();
});
test.afterAll(async () => {
  await images.close();
});

/** Serie con dos Capítulos legibles de 30 Páginas. */
async function serieLegible() {
  const serie = await seedSeries();
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.seriesSource.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" },
  });
  const chapters: Array<{ id: string }> = [];
  for (const n of [1, 2]) {
    const chapter = await prisma.chapter.create({
      data: { seriesId: serie.id, sourceId: source.id, externalId: `capitulo-${n}`, number: n },
    });
    await prisma.page.createMany({
      data: Array.from({ length: 30 }, (_, position) => ({
        chapterId: chapter.id,
        position,
        sourceUrl: images.url(`/academia/capitulo-${n}/${position}.png`),
      })),
    });
    chapters.push(chapter);
  }
  return { serie, chapters };
}

async function abrir(page: Page, slug: string, capitulo: number) {
  await page.goto(`/series/${slug}/capitulo/capitulo-${capitulo}`);
  await expect(page.getByTestId("lector-posicion")).toContainText("/30");
}

async function bajar(page: Page, pagina: number) {
  await page.getByTestId(`pagina-${pagina}`).scrollIntoViewIfNeeded();
  await expect(page.getByTestId("lector-posicion")).toContainText(`${pagina + 1}/30`);
}

const total = async () =>
  (await prisma.seriesReading.aggregate({ _sum: { count: true } }))._sum.count ?? 0;

test("sin cuenta, bajar más allá de la Página inicial suma una Lectura en el día UTC", async ({ page }) => {
  const { serie } = await serieLegible();
  await abrir(page, serie.slug, 1);
  await bajar(page, 12);
  await expect.poll(total).toBe(1);
  await bajar(page, 20);
  expect(await prisma.seriesReading.findMany()).toEqual([
    { seriesId: serie.id, day: new Date(new Date().toISOString().slice(0, 10)), count: 1 },
  ]);
});

test("con cuenta suma con la misma regla", async ({ page }) => {
  const input = { email: "ana@example.com", password: "contrasena-larga-123", username: "ana_lectora" };
  expect((await signUp(page.request, input)).status()).toBe(200);
  const url = linkFrom(await lastEmailTo(page.request, input.email));
  await skipTastes(input.email);
  await page.goto(url);
  const { serie } = await serieLegible();
  await abrir(page, serie.slug, 1);
  await bajar(page, 12);
  await expect.poll(total).toBe(1);
});

test("abrir un Capítulo y salir sin bajar no suma", async ({ page }) => {
  const { serie } = await serieLegible();
  await abrir(page, serie.slug, 1);
  await abrir(page, serie.slug, 2);
  await bajar(page, 12);
  await expect.poll(total).toBe(1);
});

test("releer el mismo Capítulo el mismo día no suma; otro Capítulo sí", async ({ page }) => {
  const { serie } = await serieLegible();
  await abrir(page, serie.slug, 1);
  await bajar(page, 12);
  await expect.poll(total).toBe(1);
  await abrir(page, serie.slug, 1);
  await bajar(page, 20);
  await abrir(page, serie.slug, 2);
  await bajar(page, 12);
  await expect.poll(total).toBe(2);
});

test("leer sin conexión no suma, ni al volver la red", async ({ page, context }) => {
  const { serie, chapters } = await serieLegible();
  await abrir(page, serie.slug, 1);
  await context.setOffline(true);
  await bajar(page, 12);
  await context.setOffline(false);
  // Seguir en el mismo Capítulo tras volver la red tampoco suma.
  await bajar(page, 20);
  await abrir(page, serie.slug, 2);
  const contada = page.waitForResponse((res) => res.url().includes(`/api/chapters/${chapters[1].id}/readings`));
  await bajar(page, 12);
  await contada;
  expect(await total()).toBe(1);
});

test("sin almacenamiento en el dispositivo, una visita avisa una sola vez", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new Error("cuota llena");
    };
  });
  const avisos: string[] = [];
  page.on("request", (req) => {
    if (req.url().endsWith("/readings")) avisos.push(req.url());
  });
  const { serie } = await serieLegible();
  await abrir(page, serie.slug, 1);
  await bajar(page, 12);
  await bajar(page, 20);
  await bajar(page, 25);
  await expect.poll(total).toBeGreaterThan(0);
  expect(avisos).toHaveLength(1);
});

test("las Lecturas simultáneas no se pierden", async ({ request }) => {
  const { chapters } = await serieLegible();
  await Promise.all(Array.from({ length: 20 }, () => request.post(`/api/chapters/${chapters[0].id}/readings`)));
  expect(await total()).toBe(20);
});

test("un Capítulo inexistente o de una Serie retirada responde 404 y no suma", async ({ request }) => {
  const { serie, chapters } = await serieLegible();
  expect((await request.post("/api/chapters/no-existe/readings")).status()).toBe(404);
  await prisma.series.update({ where: { id: serie.id }, data: { deletedAt: new Date() } });
  expect((await request.post(`/api/chapters/${chapters[0].id}/readings`)).status()).toBe(404);
  expect(await total()).toBe(0);
});
