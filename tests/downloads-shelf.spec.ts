import type { Page } from "@playwright/test";

import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { lastEmailTo, linkFrom, signUp } from "./support/auth";
import { startImageFixture, type ImageFixture } from "./support/images";
import { seedSeries } from "./support/seed";
import { abrirDescargas, descargarCapitulo, accionDeFila } from "./support/descargar";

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
    await accionDeFila(page, "capitulo-1", "Borrar");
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

const continuar = (page: Page) => page.getByTestId(`descargas-serie-${SLUG}`).getByRole("link", { name: /^Continuar/ });

const marcarLeido = async (page: Page, number: number) =>
  expect((await page.request.put(`/api/series/${SLUG}/chapters/capitulo-${number}/read`)).ok()).toBe(true);

test("«Continuar» abre sin conexión el primer Capítulo descargado no Leído", async ({ page, context }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, { capitulos: 3 });
    await prepara(page);
    for (const n of [1, 2, 3]) await descargarCapitulo(page, SLUG, `capitulo-${n}`, n);
    await marcarLeido(page, 1);
    await abrirDescargas(page);
    await expect(continuar(page)).toHaveText("Continuar · Cap. 2");

    await context.setOffline(true);
    await abrirDescargas(page);
    await continuar(page).click();
    await expect(page.getByTestId("lector-posicion")).toContainText("Capítulo 2 · 1/2");
    await context.setOffline(false);
  } finally {
    await images.close();
  }
});

test("un Capítulo terminado sin conexión deja de salir en «Continuar»", async ({ page, context }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, { capitulos: 3 });
    await prepara(page);
    for (const n of [1, 2, 3]) await descargarCapitulo(page, SLUG, `capitulo-${n}`, n);
    await marcarLeido(page, 1);
    await abrirDescargas(page);
    await expect(continuar(page)).toHaveText("Continuar · Cap. 2");

    await context.setOffline(true);
    await continuar(page).click();
    await expect(page.getByTestId("lector-posicion")).toContainText("Capítulo 2 · 1/2");
    await expect(async () => {
      await page.mouse.wheel(0, 4000);
      await expect(page.getByTestId("lector-posicion")).toContainText("2/2", { timeout: 500 });
    }).toPass();
    await abrirDescargas(page);
    await expect(continuar(page)).toHaveText("Continuar · Cap. 3");
    await context.setOffline(false);
  } finally {
    await images.close();
  }
});

test("con todo Leído, «Continuar» sigue desde el Progreso, también el pendiente de enviar", async ({
  page,
  context,
}) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, { capitulos: 4 });
    await prepara(page);
    // El 3 no se descarga: el Progreso puede estar en un Capítulo que no está en el dispositivo.
    for (const n of [1, 2, 4]) await descargarCapitulo(page, SLUG, `capitulo-${n}`, n);
    for (const n of [1, 2, 4]) await marcarLeido(page, n);

    // Sin Progreso: el primero descargado.
    await abrirDescargas(page);
    await expect(continuar(page)).toHaveText("Continuar · Cap. 1");

    const tercero = await prisma.chapter.findFirstOrThrow({ where: { externalId: "capitulo-3" } });
    const saved = await page.request.put(`/api/series/${SLUG}/progress`, {
      data: { chapterId: tercero.id, page: 0 },
    });
    expect(saved.status()).toBe(204);
    await abrirDescargas(page);
    await expect(continuar(page)).toHaveText("Continuar · Cap. 4");

    // Leer el 2 sin conexión deja un Progreso pendiente, que manda sobre lo último conocido.
    await context.setOffline(true);
    await page.goto(`/series/${SLUG}/capitulo/capitulo-2`);
    await expect(page.getByTestId("lector-posicion")).toContainText("Capítulo 2 · 1/2");
    await expect(async () => {
      await page.mouse.wheel(0, 4000);
      await expect(page.getByTestId("lector-posicion")).toContainText("2/2", { timeout: 500 });
    }).toPass();
    await abrirDescargas(page);
    await expect(continuar(page)).toHaveText("Continuar · Cap. 2");
    await context.setOffline(false);
  } finally {
    await images.close();
  }
});

test("una Serie sin portada muestra un sustituto", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, { portada: false });
    await prepara(page);
    await descargarCapitulo(page, SLUG, "capitulo-1", 1);
    await abrirDescargas(page);
    await expect(page.getByTestId("sin-portada")).toHaveText("A");
    await expect(portada(page)).toHaveCount(0);
  } finally {
    await images.close();
  }
});

test("una Descarga anterior sin portada la obtiene al abrir con red", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images);
    await prepara(page);
    await descargarCapitulo(page, SLUG, "capitulo-1", 1);
    await expect.poll(() => portadasGuardadas(page)).toHaveLength(1);
    // Como quedó una Descarga hecha antes de guardar portadas.
    await page.evaluate(() => caches.delete("offline-covers"));
    await abrirDescargas(page);
    await expect.poll(() => anchoPortada(page)).toBeGreaterThan(0);
  } finally {
    await images.close();
  }
});

test("cerrar sesión purga también las portadas y lo conocido para «Continuar»", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images);
    await prepara(page);
    await descargarCapitulo(page, SLUG, "capitulo-1", 1);
    await expect.poll(() => portadasGuardadas(page)).toHaveLength(1);
    const capitulo = await prisma.chapter.findFirstOrThrow();
    await page.request.put(`/api/series/${SLUG}/progress`, { data: { chapterId: capitulo.id, page: 0 } });
    await abrirDescargas(page);
    await expect.poll(() => page.evaluate(() => localStorage.getItem("manhwa-progress-seen"))).not.toBeNull();

    await page.goto("/ajustes");
    await page.getByRole("button", { name: "Cerrar sesión", exact: true }).click();
    await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });

    expect(await page.evaluate(() => caches.has("offline-covers"))).toBe(false);
    expect(await page.evaluate(() => localStorage.getItem("manhwa-progress-seen"))).toBeNull();
  } finally {
    await images.close();
  }
});
