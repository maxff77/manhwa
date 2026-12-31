import type { Page } from "@playwright/test";

import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { lastEmailTo, linkFrom, signUp } from "./support/auth";
import { startImageFixture, type ImageFixture } from "./support/images";
import { seedSeries } from "./support/seed";
import { abrirDescargas, descargarCapitulo } from "./support/descargar";

// Portadas y «Continuar» en la pantalla de Descargas (#112).
test.use({ serviceWorkers: "allow" });

const SLUG = "academia-de-la-ascension";

async function serieConCapitulos(images: ImageFixture, { portada = true, capitulos = 1 } = {}) {
  const serie = await seedSeries(portada ? { coverSourceUrl: images.url("/portada.png") } : {});
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.seriesSource.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" },
  });
  for (let number = 1; number <= capitulos; number++) {
    await prisma.chapter.create({
      data: {
        seriesId: serie.id,
        sourceId: source.id,
        externalId: `capitulo-${number}`,
        number,
        publishedAt: new Date("2026-01-01T12:00:00.000Z"),
        pages: {
          create: Array.from({ length: 2 }, (_, position) => ({
            position,
            sourceUrl: images.url(`/academia/capitulo-${number}/${position}.png`),
          })),
        },
      },
    });
  }
}

/** Sesión en el navegador y service worker al mando. */
async function prepara(page: Page) {
  const input = { email: "ana@example.com", password: "contrasena-larga-123", username: "ana_lectora" };
  expect((await signUp(page.request, input)).status()).toBe(200);
  await page.goto(linkFrom(await lastEmailTo(page.request, input.email)));
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true });
      });
    }
  });
}

const portada = (page: Page) => page.getByTestId(`descargas-serie-${SLUG}`).locator("img");
const anchoPortada = (page: Page) => portada(page).evaluate((img: HTMLImageElement) => img.naturalWidth);

/** Portadas guardadas en el dispositivo. */
const portadasGuardadas = (page: Page) =>
  page.evaluate(async () => {
    const cache = await caches.open("offline-covers");
    return (await cache.keys()).map((r) => new URL(r.url).pathname);
  });

async function borrarTodo(page: Page) {
  await page.getByRole("button", { name: /^Borrar todo de esta Serie/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Borrar", exact: true }).click();
  await expect(page.getByTestId(`descargas-serie-${SLUG}`)).toHaveCount(0);
}

test("la portada se guarda con la primera Descarga, se ve sin conexión y se borra con la última", async ({
  page,
  context,
}) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, { capitulos: 2 });
    await prepara(page);
    await descargarCapitulo(page, SLUG, "capitulo-1", 1);
    await descargarCapitulo(page, SLUG, "capitulo-2", 2);
    await expect.poll(() => portadasGuardadas(page)).toEqual([`/api/covers/${SLUG}`]);

    await context.setOffline(true);
    await abrirDescargas(page);
    await expect.poll(() => anchoPortada(page)).toBeGreaterThan(0);

    // Queda otra Descarga de la Serie: la portada se conserva.
    await page.getByRole("button", { name: /^Borrar la Descarga de .* Capítulo 1$/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Borrar", exact: true }).click();
    await expect(page.getByTestId("descarga-capitulo-1")).toHaveCount(0);
    expect(await portadasGuardadas(page)).toHaveLength(1);

    await borrarTodo(page);
    await expect.poll(() => portadasGuardadas(page)).toEqual([]);
    await context.setOffline(false);
  } finally {
    await images.close();
  }
});
