import { devices } from "@playwright/test";

import { lastEmailTo, linkFrom, signUp } from "./support/auth";
import { expect, test } from "./support/db";

// Invitación a instalar la PWA. El diálogo nativo no existe en el navegador de
// pruebas: se simula el evento `beforeinstallprompt`.
const { defaultBrowserType: _a, ...pixel } = devices["Pixel 7"];
const { defaultBrowserType: _b, ...iphone } = devices["iPhone 13"];

const panel = "invitacion-instalar";

/** La invitación se abre desde el lector y Descargar; aquí se llama por Ajustes o por el final del Capítulo. */
async function terminarCapitulo(page: import("@playwright/test").Page) {
  const { startImageFixture } = await import("./support/images");
  const { seedSeries } = await import("./support/seed");
  const { prisma } = await import("../src/lib/db");
  const images = await startImageFixture();
  const serie = await seedSeries();
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.seriesSource.create({ data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" } });
  const chapter = await prisma.chapter.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "capitulo-1", number: 1 },
  });
  for (const position of [0, 1, 2, 3, 4, 5]) {
    await prisma.page.create({
      data: { chapterId: chapter.id, position, sourceUrl: images.url(`/academia/capitulo-1/${position}.png`) },
    });
  }
  await page.goto(`/series/${serie.slug}/capitulo/capitulo-1`);
  await expect(page.locator("figure img").first()).toBeVisible();
  await page.waitForTimeout(500);
  await page.mouse.wheel(0, 200);
  await page.waitForTimeout(200);
  await page.evaluate(() => window.scrollTo(0, document.querySelector("main")!.scrollHeight));
  return images;
}

test.describe("Android", () => {
  test.use({ ...pixel, viewport: { width: 412, height: 500 } });

  test("al terminar un Capítulo invita, «Ahora no» la calla y con el evento ofrece Instalar", async ({ page }) => {
    const images = await terminarCapitulo(page);
    try {
      await expect(page.getByTestId(panel)).toBeVisible();
      await page.screenshot({ path: "test-results/instalar-android-menu.png" });
      await page.getByRole("button", { name: "Cerrar" }).click();
      await expect(page.getByTestId(panel)).toHaveCount(0);
      const hasta = await page.evaluate(() => Number(localStorage.getItem("suki:instalar:hasta")) - Date.now());
      expect(hasta).toBeGreaterThan(6 * 24 * 60 * 60 * 1000);

      await page.evaluate(() => localStorage.clear());
      await page.evaluate(() => {
        const event = Object.assign(new Event("beforeinstallprompt"), {
          prompt: async () => {
            (window as unknown as { pidio: boolean }).pidio = true;
            return { outcome: "accepted" };
          },
        });
        window.dispatchEvent(event);
      });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(300);
      await page.evaluate(() => window.scrollTo(0, document.querySelector("main")!.scrollHeight));
      await expect(page.getByTestId(panel)).toBeVisible();
      await page.waitForTimeout(700);
      await page.screenshot({ path: "test-results/instalar-android.png" });
      await page.getByTestId(panel).getByRole("button", { name: "Instalar", exact: true }).click();
      expect(await page.evaluate(() => (window as unknown as { pidio: boolean }).pidio)).toBe(true);
      await expect(page.getByTestId(panel)).toHaveCount(0);
    } finally {
      await images.close();
    }
  });
});

test.describe("iPhone", () => {
  test.use({ ...iphone, viewport: { width: 390, height: 664 } });

  test("explica los pasos de Compartir", async ({ page }) => {
    const images = await terminarCapitulo(page);
    try {
      await expect(page.getByTestId(panel)).toContainText("Añadir a pantalla de inicio");
      await page.waitForTimeout(700);
      await page.screenshot({ path: "test-results/instalar-iphone.png" });
    } finally {
      await images.close();
    }
  });
});

test.describe("dentro de Instagram", () => {
  test.use({ ...pixel, userAgent: `${pixel.userAgent} Instagram 300.0`, viewport: { width: 412, height: 700 } });

  test("pide abrir en el navegador y ofrece copiar el enlace", async ({ page }) => {
    const images = await terminarCapitulo(page);
    try {
      await expect(page.getByTestId(panel).getByRole("button", { name: "Copiar enlace" })).toBeVisible();
      await page.waitForTimeout(700);
      await page.screenshot({ path: "test-results/instalar-instagram.png" });
    } finally {
      await images.close();
    }
  });
});

test("en escritorio no invita", async ({ page }) => {
  const images = await terminarCapitulo(page);
  try {
    await page.waitForTimeout(800);
    await expect(page.getByTestId(panel)).toHaveCount(0);
  } finally {
    await images.close();
  }
});

test.describe("descargar y Ajustes en el teléfono", () => {
  test.use({ ...pixel, viewport: { width: 412, height: 900 }, serviceWorkers: "allow" });

  test("Descargar invita primero, deja seguir, y Ajustes abre la invitación", async ({ page }) => {
    const images = await terminarCapitulo(page);
    try {
      const input = { email: "ana@example.com", password: "contrasena-larga-123", username: "ana_lectora" };
      expect((await signUp(page.request, input)).status()).toBe(200);
      await page.goto(linkFrom(await lastEmailTo(page.request, input.email)));
      // Cerrada hace un momento: al descargar debe salir igual.
      await page.evaluate(() => localStorage.setItem("suki:instalar:hasta", String(Date.now() + 1e9)));

      await page.goto("/series/academia-de-la-ascension");
      await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
      await page.getByRole("checkbox", { name: /Capítulo 1$/ }).check({ force: true });
      const barra = page.getByTestId("descarga-barra");
      await barra.getByRole("button", { name: "Descargar (1)" }).click();
      // La hoja entra animada desde abajo: se espera a que llegue antes de tocarla (con CPU lenta fallaba).
      const seguir = page.getByRole("button", { name: "Descargar de todos modos" });
      await expect(seguir).toBeInViewport({ ratio: 1 });
      await seguir.click();
      await expect(page.getByTestId(panel)).toHaveCount(0);
      // La cola termina y sale del modo de selección.
      await expect(barra).toHaveCount(0);

      await page.goto("/ajustes");
      await page.getByRole("button", { name: "Instalar app" }).click();
      await expect(page.getByTestId(panel)).toBeVisible();
    } finally {
      await images.close();
    }
  });
});
