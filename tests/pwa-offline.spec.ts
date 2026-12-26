import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { startImageFixture } from "./support/images";
import { seedSeries } from "./support/seed";

// La suite bloquea los service workers (playwright.config.ts): el SWR servía
// HTML de un test anterior. Solo este archivo los vuelve a permitir.
test.use({ serviceWorkers: "allow" });

/** Espera a que el SW esté activo y controle la página (solo se registra en producción). */
async function waitForServiceWorker(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), {
          once: true,
        });
      });
    }
    return registration.scope;
  });
}

test("la app expone manifest instalable con iconos y theme-color", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    "href",
    "/manifest.webmanifest",
  );
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    "href",
    "/apple-touch-icon.png",
  );
  expect(await page.locator('meta[name="theme-color"]').count()).toBeGreaterThan(0);

  const manifest = await page.request.get("/manifest.webmanifest");
  expect(manifest.status()).toBe(200);
  const body = await manifest.json();
  expect(body.name).toBe("Suki");
  expect(body.display).toBe("standalone");
  expect(body.start_url).toBe("/");
  const sizes = body.icons.map((icon: { sizes: string }) => icon.sizes);
  expect(sizes).toContain("192x192");
  expect(sizes).toContain("512x512");
  expect(body.icons.some((icon: { purpose?: string }) => icon.purpose === "maskable")).toBe(true);

  for (const icon of body.icons as { src: string }[]) {
    expect((await page.request.get(icon.src)).status()).toBe(200);
  }
});

test("el service worker se sirve en producción y precachea el shell", async ({ page }) => {
  const response = await page.request.get("/serwist/sw.js");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("javascript");
  expect(response.headers()["service-worker-allowed"]).toBe("/");

  await waitForServiceWorker(page);
  const cached = await page.evaluate(async () => {
    const keys = await caches.keys();
    const precache = keys.find((key) => key.includes("precache"));
    if (!precache) return [];
    const cache = await caches.open(precache);
    return (await cache.keys()).map((request) => new URL(request.url).pathname);
  });
  expect(cached).toContain("/~offline");
  expect(cached).toContain("/~reader");
  expect(cached).toContain("/manifest.webmanifest");
});

test("sin conexión una ruta no cacheada muestra «Sin conexión» con Descargas y Biblioteca", async ({
  page,
  context,
}) => {
  await waitForServiceWorker(page);

  // SWR solo sirve lo que ya se visitó con red: la Biblioteca entra en caché aquí.
  await page.goto("/biblioteca");
  await expect(page.getByRole("heading", { level: 1, name: "Biblioteca" })).toBeVisible();

  await context.setOffline(true);
  await page.goto("/ajustes");
  await expect(page.getByRole("heading", { level: 1, name: "Sin conexión" })).toBeVisible();
  // La barra del shell también nombra «Biblioteca»: los accesos de la página
  // se buscan dentro de <main>, no en toda la pantalla.
  const contenido = page.locator("#contenido");
  // «Descargas» apunta al ancla de la sección que creó #34; «Biblioteca» a la
  // página. Ambos accesos se prueban navegando, no solo leyendo el href.
  await expect(contenido.getByRole("link", { name: "Descargas" })).toHaveAttribute(
    "href",
    "/biblioteca#descargas",
  );
  await expect(contenido.getByRole("link", { name: "Biblioteca" })).toHaveAttribute(
    "href",
    "/biblioteca",
  );

  // Los accesos funcionan sin red: la Biblioteca ya está en el shell cacheado.
  await contenido.getByRole("link", { name: "Descargas" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Biblioteca" })).toBeVisible();

  await context.setOffline(false);
});

test("el Catálogo es network-only: sin conexión cae en la página offline", async ({
  page,
  context,
}) => {
  await waitForServiceWorker(page);
  await context.setOffline(true);
  for (const path of ["/", "/catalogo"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: "Sin conexión" })).toBeVisible();
  }
  await context.setOffline(false);
});

test("el shell del lector se sirve sin conexión para un Capítulo nunca visitado", async ({
  page,
  context,
}) => {
  await waitForServiceWorker(page);

  // Ninguna visita previa a este Capítulo: lo único que puede responderlo es el
  // shell precacheado (/~reader) vía navigateFallback.
  await context.setOffline(true);
  await page.goto("/series/nunca-visitada/capitulo/cap-99");

  // El shell arranca y el lector pide su manifiesto; sin red no hay Páginas, así
  // que ofrece volver a la Serie. Lo probado es que la ruta existe offline.
  await expect(page.getByText("Sin conexión y este Capítulo no está descargado")).toBeVisible();
  await expect(page.getByRole("link", { name: "Volver a la Serie" })).toHaveAttribute(
    "href",
    "/series/nunca-visitada",
  );
  await expect(page.getByRole("link", { name: "Abrir Descargas" })).toHaveAttribute(
    "href",
    "/biblioteca#descargas",
  );

  await context.setOffline(false);
});

test("el lector carga Páginas de otro origen con el service worker activo", async ({ page }) => {
  const images = await startImageFixture();
  try {
    const serie = await seedSeries();
    const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
    await prisma.seriesSource.create({ data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" } });
    const chapter = await prisma.chapter.create({
      data: { seriesId: serie.id, sourceId: source.id, externalId: "capitulo-1", number: 1, publishedAt: new Date("2026-01-01T12:00:00.000Z") },
    });
    await prisma.page.createMany({
      data: [0, 1, 2].map((position) => ({ chapterId: chapter.id, position, sourceUrl: images.url(`/academia/capitulo-1/${position}.png`) })),
    });

    await waitForServiceWorker(page);
    await page.goto("/series/academia-de-la-ascension/capitulo/capitulo-1");
    await expect(page.getByTestId("lector-posicion")).toContainText("Capítulo 1 ");
    // El fixture sirve en otro puerto: mismo caso que el CDN de Olympus.
    // Si el SW responde el origen cruzado con fetch(request), el re-fetch
    // falla y ninguna Página decodifica (medido en #32).
    await page.waitForFunction(
      () => Array.from(document.querySelectorAll("figure img")).some((i) => (i as HTMLImageElement).naturalWidth > 0),
      undefined,
      { timeout: 8000 },
    );
    await expect(page.getByText("No se pudo cargar la Página", { exact: false })).toHaveCount(0);
  } finally {
    await images.close();
  }
});
