import type { Page } from "@playwright/test";

import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { lastEmailTo, linkFrom, signUp } from "./support/auth";
import { startImageFixture, type ImageFixture } from "./support/images";
import { seedSeries } from "./support/seed";

// Aviso global de la Cola de descarga (#109, padre #106).
test.use({ serviceWorkers: "allow", viewport: { width: 1280, height: 900 } });

const SERIE = "/series/academia-de-la-ascension";

async function serieConCapitulos(images: ImageFixture, count: number) {
  const serie = await seedSeries();
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.seriesSource.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" },
  });
  for (let n = 1; n <= count; n++) {
    await prisma.chapter.create({
      data: {
        seriesId: serie.id,
        sourceId: source.id,
        externalId: `capitulo-${n}`,
        number: n,
        publishedAt: new Date(`2026-01-0${n}T12:00:00.000Z`),
        pages: {
          create: [0, 1].map((position) => ({
            position,
            sourceUrl: images.url(`/academia/capitulo-${n}/${position}.png`),
          })),
        },
      },
    });
  }
}

/**
 * Deja la Cola parada en el Capítulo 2 (su lista de Páginas no responde hasta
 * `soltar`) con los tres Capítulos pedidos desde la Serie.
 */
async function colaEnMarcha(page: Page, images: ImageFixture) {
  await serieConCapitulos(images, 3);
  const input = { email: "ana@example.com", password: "contrasena-larga-123", username: "ana_lectora" };
  expect((await signUp(page.request, input)).status()).toBe(200);
  await page.goto(linkFrom(await lastEmailTo(page.request, input.email)));
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }),
      );
    }
  });
  await page.goto(SERIE);
  let soltar = () => {};
  const retenida = new Promise<void>((resolve) => (soltar = resolve));
  await page.context().route("**/chapters/capitulo-2/pages", async (route) => {
    await retenida;
    await route.continue();
  });
  await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
  await page.getByRole("button", { name: "Todos", exact: true }).click();
  await page.getByTestId("descarga-barra").getByRole("button", { name: "Descargar (3)" }).click();
  await expect(page.getByTestId("capitulo-estado-capitulo-1")).toContainText("Descargado", {
    timeout: 20_000,
  });
  return { soltar };
}

const irA = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Navegación principal" }).getByRole("link", { name }).click();

test("fuera de la Serie el aviso muestra el avance de la Cola y permite cancelarla", async ({ page }) => {
  const images = await startImageFixture();
  try {
    const { soltar } = await colaEnMarcha(page, images);
    await irA(page, "Catálogo");
    await expect(page).toHaveURL("/catalogo");

    const aviso = page.getByTestId("cola-aviso");
    // Región viva: el lector de pantalla oye cada cambio del texto.
    await expect(aviso.getByTestId("cola-avance")).toHaveAttribute("aria-live", "polite");
    await expect(aviso.getByTestId("cola-avance")).toHaveText("Descargando 2 de 3");
    const barra = aviso.getByRole("progressbar", { name: "Avance de la Cola de descarga" });
    await expect(barra).toHaveAttribute("aria-valuetext", "1 de 3 descargados");
    // Solo transform: animar el ancho obliga a recalcular el diseño.
    await expect(barra.locator("[data-slot=progress-bar-fill]")).toHaveCSS("transition-property", "transform");

    // El aviso no tapa el pie.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.getByRole("contentinfo").getByRole("link", { name: "Contacto" }).click({ timeout: 5000 });
    await expect(page).toHaveURL("/contacto");

    await aviso.getByRole("button", { name: "Cancelar" }).click();
    await expect(aviso.getByRole("progressbar")).toHaveCount(0);
    await expect(aviso.getByTestId("cola-avance")).toHaveText("");
    soltar();
    // Lo cancelado no empieza: al volver, solo el 1 quedó descargado.
    await page.waitForTimeout(1500);
    await page.goto(SERIE);
    await expect(page.getByTestId("capitulo-estado-capitulo-1")).toContainText("Descargado");
    await expect(page.getByTestId("capitulo-estado-capitulo-2")).toHaveCount(0);
  } finally {
    await images.close();
  }
});

test("en la Serie manda la barra de selección y en el lector no hay aviso", async ({ page }) => {
  const images = await startImageFixture();
  try {
    const { soltar } = await colaEnMarcha(page, images);
    // En la Serie de la Cola la barra ya da el avance: no se repite.
    await expect(page.getByTestId("descarga-barra")).toContainText("Descargando");
    await expect(page.getByTestId("cola-aviso")).toBeHidden();

    await irA(page, "Catálogo");
    await expect(page.getByTestId("cola-aviso")).toBeVisible();
    const lector = await page.goto(`${SERIE}/capitulo/capitulo-1`);
    expect(lector?.fromServiceWorker()).toBe(true);
    await expect(page.getByText(/Retomando la descarga/)).toBeVisible();
    await expect(page.getByTestId("cola-aviso")).toHaveCount(0);
    soltar();
  } finally {
    await images.close();
  }
});

test("al seleccionar en otra Serie, la barra sigue dando el avance de la Cola y permite cancelarla", async ({ page }) => {
  const images = await startImageFixture();
  try {
    const { soltar } = await colaEnMarcha(page, images);
    const otra = await seedSeries({ slug: "otra-serie", title: "Otra Serie", titleNormalized: "otra serie" });
    const source = await prisma.source.findFirstOrThrow();
    await prisma.seriesSource.create({ data: { seriesId: otra.id, sourceId: source.id, externalId: "otra" } });
    await prisma.chapter.create({
      data: { seriesId: otra.id, sourceId: source.id, externalId: "otro-1", number: 1 },
    });

    await page.goto("/series/otra-serie");
    await expect(page.getByTestId("cola-aviso")).toBeVisible();
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    const barra = page.getByTestId("descarga-barra");
    await expect(page.getByTestId("cola-aviso")).toBeHidden();
    await expect(barra.getByTestId("cola-avance")).toContainText("Descargando");
    await barra.getByRole("button", { name: "Cancelar descarga" }).click();
    await expect(barra.getByRole("progressbar")).toHaveCount(0);
    // Cancelar la Cola no sale del modo de selección.
    await expect(barra.getByRole("button", { name: "Descargar (0)" })).toBeVisible();
    soltar();
  } finally {
    await images.close();
  }
});
