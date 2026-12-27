import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { lastEmailTo, linkFrom, ORIGIN, signUp, verifiedUser } from "./support/auth";
import { startImageFixture, type ImageFixture } from "./support/images";
import { seedSeries } from "./support/seed";
import { descargarCapitulo } from "./support/descargar";

// Progreso offline (#36, offline-pwa.md §Progreso sin conexión). Seam: la app
// corriendo sobre el build, como progress.spec.ts (v1.md: un solo seam).

const PASSWORD = "contrasena-larga-123";

/** Serie con tres Capítulos; el 2 tiene 30 Páginas servidas por el fixture local. */
async function serieConLector(images: ImageFixture) {
  const serie = await seedSeries();
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.seriesSource.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" },
  });
  const chapters: Array<{ id: string }> = [];
  for (const n of [1, 2, 3]) {
    chapters.push(
      await prisma.chapter.create({
        data: {
          seriesId: serie.id,
          sourceId: source.id,
          externalId: `capitulo-${n}`,
          number: n,
          publishedAt: new Date(`2026-01-0${n}T12:00:00.000Z`),
        },
      }),
    );
  }
  await prisma.page.createMany({
    data: Array.from({ length: 30 }, (_, position) => ({
      chapterId: chapters[1].id,
      position,
      sourceUrl: images.url(`/academia/capitulo-2/${position}.png`),
    })),
  });
  return { serie, chapters };
}

/** La sesión vive en la pestaña (ver downloads.spec.ts). */
async function entrar(page: import("@playwright/test").Page) {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  expect((await signUp(page.request, input)).status()).toBe(200);
  const url = linkFrom(await lastEmailTo(page.request, input.email));
  expect((await page.goto(url))?.status()).toBe(200);
}

test("el Progreso leído sin conexión se envía al volver la red", async ({ page, context }) => {
  const images = await startImageFixture();
  try {
    await entrar(page);
    const { serie, chapters } = await serieConLector(images);
    const progreso = async () =>
      (await (await page.request.get(`/api/series/${serie.slug}/progress`)).json()).progress;

    await page.goto(`/series/${serie.slug}/capitulo/capitulo-2`);
    await expect(page.getByTestId("pagina-0")).toBeAttached();
    await expect(page.getByTestId("lector-posicion")).toContainText("1/30");
    // Con red, bajar a la Página 5 ya escribe: el lector está atento.
    await page.getByTestId("pagina-5").scrollIntoViewIfNeeded();
    await expect.poll(progreso).toEqual({ externalId: "capitulo-2", page: 5 });

    // Sin red: leer hasta la Página 14 no llega al servidor.
    await context.setOffline(true);
    await page.getByTestId("pagina-14").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("lector-posicion")).toContainText("15/30");
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await context.setOffline(false);
    // Estado visible otra vez; el evento `online` dispara el vaciado de la cola.
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      window.dispatchEvent(new Event("online"));
    });

    await expect.poll(progreso, { timeout: 10_000 }).toEqual({ externalId: "capitulo-2", page: 14 });
    expect(
      (await prisma.progress.findFirstOrThrow({ where: { seriesId: serie.id } })).chapterId,
    ).toBe(chapters[1].id);
  } finally {
    await images.close();
  }
});

test.describe("401 al vaciar la cola", () => {
  // Las Descargas viven en Cache Storage vía service worker (como downloads.spec.ts).
  test.use({ serviceWorkers: "allow" });

  async function waitForServiceWorker(page: import("@playwright/test").Page) {
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise<void>((resolve) => {
          navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true });
        });
      }
    });
  }

  /** Descarga el Capítulo 2, lee sin red hasta la Página 14 y vuelve la red con la cola llena. */
  async function leerSinRedConDescarga(
    page: import("@playwright/test").Page,
    context: import("@playwright/test").BrowserContext,
    slug: string,
    antesDeVolver: () => Promise<void>,
  ) {
    await page.goto("/");
    await waitForServiceWorker(page);
    await descargarCapitulo(page, slug, "capitulo-2", 2);
    await page.goto(`/series/${slug}/capitulo/capitulo-2`);
    // El arranque anotó cuándo caduca la sesión.
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("manhwa-session-expires")))
      .not.toBeNull();
    await page.getByTestId("pagina-5").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("lector-posicion")).toContainText("6/30");

    await context.setOffline(true);
    await page.getByTestId("pagina-14").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("lector-posicion")).toContainText("15/30");
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await antesDeVolver();
    await context.setOffline(false);
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      window.dispatchEvent(new Event("online"));
    });
    await expect(page).toHaveURL(/\/entrar/, { timeout: 10_000 });
    // La URL cambia antes de que el documento nuevo esté listo: sin esperar,
    // un evaluate se pierde con «Execution context was destroyed».
    await page.waitForLoadState("load");
  }

  test("un 401 con la sesión local aún vigente purga las Descargas y pide login", async ({ page, context }) => {
    const images = await startImageFixture();
    try {
      await entrar(page);
      const { serie } = await serieConLector(images);
      await leerSinRedConDescarga(page, context, serie.slug, async () => {
        // Cuenta revocada: el servidor ya no conoce la sesión, pero la fecha local sigue vigente.
        await prisma.session.deleteMany();
      });
      expect(await page.evaluate(() => caches.has("offline-pages"))).toBe(false);
    } finally {
      await images.close();
    }
  });

  test("un 401 con la sesión caducada por fecha conserva las Descargas y pide login", async ({ page, context }) => {
    const images = await startImageFixture();
    try {
      await entrar(page);
      const { serie } = await serieConLector(images);
      await leerSinRedConDescarga(page, context, serie.slug, async () => {
        await prisma.session.deleteMany();
        await page.evaluate(() =>
          localStorage.setItem("manhwa-session-expires", String(Date.now() - 60_000)),
        );
      });
      const guardadas = await page.evaluate(async () => {
        const cache = await caches.open("offline-pages");
        return (await cache.keys()).length;
      });
      expect(guardadas).toBe(30);
    } finally {
      await images.close();
    }
  });

  test("una sesión revocada sin Progreso pendiente también purga las Descargas", async ({ page }) => {
    const images = await startImageFixture();
    try {
      await entrar(page);
      const { serie } = await serieConLector(images);
      await page.goto("/");
      await waitForServiceWorker(page);
      await descargarCapitulo(page, serie.slug, "capitulo-2", 2);
      // Un arranque anota cuándo caduca la sesión.
      await page.goto("/");
      await expect
        .poll(() => page.evaluate(() => localStorage.getItem("manhwa-session-expires")))
        .not.toBeNull();
      expect(await colaDeProgreso(page)).toBe(0);
      // La marca ya estaba del arranque anterior: sin esperar a la red, la consulta de
      // sesión de este puede llegar tras revocarla y redirigir en mitad del goto.
      await page.waitForLoadState("networkidle");

      await prisma.session.deleteMany();
      await page.goto("/");

      await expect(page).toHaveURL(/\/entrar/, { timeout: 10_000 });
      await page.waitForLoadState("load");
      expect(await page.evaluate(() => caches.has("offline-pages"))).toBe(false);
    } finally {
      await images.close();
    }
  });
});

/** Entradas pendientes en la cola de Progreso (IndexedDB local). */
function colaDeProgreso(page: import("@playwright/test").Page) {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open("manhwa-progress-queue");
        open.onerror = () => resolve(0);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains("queue")) {
            db.close();
            return resolve(0);
          }
          const count = db.transaction("queue").objectStore("queue").count();
          count.onsuccess = () => {
            db.close();
            resolve(count.result);
          };
          count.onerror = () => {
            db.close();
            resolve(0);
          };
        };
      }),
  );
}

test("cerrar sesión purga la cola de Progreso pendiente", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await entrar(page);
    const { serie } = await serieConLector(images);
    // Los envíos de Progreso fallan por red: la posición queda en la cola.
    await page.route("**/progress", (route) =>
      route.request().method() === "PUT" ? route.abort() : route.continue(),
    );
    await page.goto(`/series/${serie.slug}/capitulo/capitulo-2`);
    await expect(page.getByTestId("pagina-0")).toBeAttached();
    await page.getByTestId("pagina-5").scrollIntoViewIfNeeded();
    await expect.poll(() => colaDeProgreso(page)).toBe(1);

    await page.goto("/ajustes");
    await page.getByRole("button", { name: "Cerrar sesión", exact: true }).click();
    await expect(page).toHaveURL("/");
    expect(await colaDeProgreso(page)).toBe(0);
  } finally {
    await images.close();
  }
});

test("un 5xx online deja la posición en la cola y se reenvía al vaciar", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await entrar(page);
    const { serie, chapters } = await serieConLector(images);
    await page.route("**/progress", (route) =>
      route.request().method() === "PUT"
        ? route.fulfill({ status: 503, body: "{}" })
        : route.continue(),
    );
    await page.goto(`/series/${serie.slug}/capitulo/capitulo-2`);
    await expect(page.getByTestId("pagina-0")).toBeAttached();
    await page.getByTestId("pagina-5").scrollIntoViewIfNeeded();
    await expect.poll(() => colaDeProgreso(page)).toBe(1);
    expect(await prisma.progress.count()).toBe(0);

    await page.unroute("**/progress");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect.poll(() => colaDeProgreso(page)).toBe(0);
    expect(await prisma.progress.findFirstOrThrow({ where: { seriesId: serie.id } })).toMatchObject({
      chapterId: chapters[1].id,
      page: 5,
    });
  } finally {
    await images.close();
  }
});

test("la cola de una cuenta no se envía con la sesión de otra", async ({ page, browser }) => {
  const images = await startImageFixture();
  try {
    await entrar(page);
    const { serie } = await serieConLector(images);
    await page.route("**/progress", (route) =>
      route.request().method() === "PUT" ? route.abort() : route.continue(),
    );
    await page.goto(`/series/${serie.slug}/capitulo/capitulo-2`);
    await expect(page.getByTestId("pagina-0")).toBeAttached();
    await page.getByTestId("pagina-5").scrollIntoViewIfNeeded();
    await expect.poll(() => colaDeProgreso(page)).toBe(1);

    // Otra cuenta entra en este mismo navegador (misma jarra de cookies). Se
    // crea desde un contexto limpio: un POST con cookie exige Origin.
    const limpio = await browser.newContext();
    try {
      await verifiedUser(limpio.request, {
        email: "bea@example.com",
        password: PASSWORD,
        username: "bea_lectora",
      });
    } finally {
      await limpio.close();
    }
    const cambio = await page.request.post("/api/auth/sign-in/email", {
      data: { email: "bea@example.com", password: PASSWORD },
      headers: ORIGIN,
    });
    expect(cambio.status()).toBe(200);
    await page.unroute("**/progress");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));

    await expect.poll(() => colaDeProgreso(page)).toBe(0);
    expect(await prisma.progress.count()).toBe(0);
  } finally {
    await images.close();
  }
});

test("borrar la cuenta purga la cola de Progreso pendiente", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await entrar(page);
    const { serie } = await serieConLector(images);
    await page.route("**/progress", (route) =>
      route.request().method() === "PUT" ? route.abort() : route.continue(),
    );
    await page.goto(`/series/${serie.slug}/capitulo/capitulo-2`);
    await expect(page.getByTestId("pagina-0")).toBeAttached();
    await page.getByTestId("pagina-5").scrollIntoViewIfNeeded();
    await expect.poll(() => colaDeProgreso(page)).toBe(1);

    await page.goto("/ajustes");
    await page.getByRole("button", { name: "Borrar mi cuenta" }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByLabel("Confirma tu email").fill("ana@example.com");
    await dialog.getByLabel("Confirma tu contraseña", { exact: true }).fill(PASSWORD);
    await dialog.getByRole("button", { name: "Borrar definitivamente" }).click();
    await expect(page).toHaveURL("/");
    expect(await colaDeProgreso(page)).toBe(0);
  } finally {
    await images.close();
  }
});
