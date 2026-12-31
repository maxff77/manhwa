import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { lastEmailTo, linkFrom, signUp } from "./support/auth";
import { startImageFixture, type ImageFixture } from "./support/images";
import { seedSeries } from "./support/seed";
import { abrirDescargas, descargarCapitulo } from "./support/descargar";

// Las Descargas viven en el service worker (Cache Storage) y solo se registra
// en producción: este archivo los permite, como pwa-offline.spec.ts.
test.use({ serviceWorkers: "allow" });

const PASSWORD = "contrasena-larga-123";

/** Serie con un Capítulo de 6 Páginas servidas por el fixture local. */
async function serieConCapitulo(images: ImageFixture) {
  const serie = await seedSeries();
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.seriesSource.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" },
  });
  const chapter = await prisma.chapter.create({
    data: {
      seriesId: serie.id,
      sourceId: source.id,
      externalId: "capitulo-1",
      number: 1,
      publishedAt: new Date("2026-01-01T12:00:00.000Z"),
    },
  });
  const pages = await Promise.all(
    Array.from({ length: 6 }, (_, position) =>
      prisma.page.create({
        data: {
          chapterId: chapter.id,
          position,
          sourceUrl: images.url(`/academia/capitulo-1/${position}.png`),
        },
      }),
    ),
  );
  return { serie, chapter, pages };
}

/**
 * La sesión tiene que vivir en el NAVEGADOR, no solo en el `request` de la
 * suite: son contextos distintos y el lector pide /progress con las cookies
 * de la página. El enlace de verificación se abre en la propia pestaña, que
 * es como entra un Usuario real (mismo patrón que progress.spec.ts).
 */
async function entrar(page: import("@playwright/test").Page) {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  expect((await signUp(page.request, input)).status()).toBe(200);
  const url = linkFrom(await lastEmailTo(page.request, input.email));
  expect((await page.goto(url))?.status()).toBe(200);
}

/** Espera a que el SW controle la página. */
async function waitForServiceWorker(page: import("@playwright/test").Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), {
          once: true,
        });
      });
    }
  });
}

/** Claves guardadas en Cache Storage bajo el proxy de Descargas. */
function cachedPages(page: import("@playwright/test").Page) {
  return page.evaluate(async () => {
    const cache = await caches.open("offline-pages");
    return (await cache.keys()).map((r) => new URL(r.url).pathname);
  });
}

test("descargar un Capítulo guarda sus Páginas en Cache Storage y su manifiesto en IndexedDB", async ({
  page,
}) => {
  const images = await startImageFixture();
  try {
    const { pages } = await serieConCapitulo(images);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await descargarCapitulo(page, "academia-de-la-ascension", "capitulo-1", 1);

    const keys = await cachedPages(page);
    for (const p of pages) {
      expect(keys).toContain(`/api/offline/pages/${p.id}`);
    }

    // El manifiesto vive en IndexedDB con tamaño real medido del cuerpo.
    const record = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open("manhwa-downloads", 1);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const rows = await new Promise<unknown[]>((resolve, reject) => {
        const req = db.transaction("chapters").objectStore("chapters").getAll();
        req.onsuccess = () => resolve(req.result as unknown[]);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return rows[0] as { state: string; done: number; bytes: number; origin: string };
    });
    expect(record.state).toBe("listo");
    expect(record.done).toBe(6);
    expect(record.origin).toBe("manual");
    // 6 × 70 B del PNG 1×1 del fixture: tamaño real, sin padding de cuota.
    expect(record.bytes).toBe(420);
  } finally {
    await images.close();
  }
});

test("un Capítulo descargado se lee sin conexión desde el shell", async ({ page, context }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulo(images);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await descargarCapitulo(page, "academia-de-la-ascension", "capitulo-1", 1);

    // Sin red y con el fixture de imágenes apagado: lo único que puede servir
    // las Páginas es Cache Storage.
    await images.close();
    await context.setOffline(true);
    await page.goto("/series/academia-de-la-ascension/capitulo/capitulo-1");
    await expect(page.getByTestId("lector-posicion")).toContainText("Capítulo 1 · 1/6");
    await page.waitForFunction(
      () =>
        Array.from(document.querySelectorAll("figure img")).some(
          (i) => (i as HTMLImageElement).naturalWidth > 0,
        ),
      undefined,
      { timeout: 8000 },
    );
    await expect(page.getByText("No se pudo cargar la Página", { exact: false })).toHaveCount(0);
    await context.setOffline(false);
  } finally {
    await images.close().catch(() => {});
  }
});

test.describe("sin service worker (next dev, o antes de que tome el control)", () => {
  test.use({ serviceWorkers: "block" });

  test("un Capítulo descargado muestra sus Páginas desde Cache Storage aunque el proxy falle", async ({
    page,
  }) => {
    const images = await startImageFixture();
    try {
      await serieConCapitulo(images);
      await entrar(page);
      await descargarCapitulo(page, "academia-de-la-ascension", "capitulo-1", 1);

      // Sin SW, la ruta del proxy es el proxy real. Se corta (como una Fuente
      // caída: 502) y el fixture se apaga: solo Cache Storage puede servir.
      await images.close();
      await page.route("**/api/offline/pages/**", (route) =>
        route.fulfill({ status: 502, json: { error: "La Fuente no entregó la Página" } }),
      );
      await page.goto("/series/academia-de-la-ascension/capitulo/capitulo-1");
      await expect(page.getByTestId("lector-posicion")).toContainText("Capítulo 1 · 1/6");
      expect(await page.evaluate(() => Boolean(navigator.serviceWorker?.controller))).toBe(false);
      await page.waitForFunction(
        () =>
          Array.from(document.querySelectorAll("figure img")).some(
            (i) => (i as HTMLImageElement).naturalWidth > 0,
          ),
        undefined,
        { timeout: 8000 },
      );
      await expect(page.getByText("No se pudo cargar la Página", { exact: false })).toHaveCount(0);
    } finally {
      await images.close().catch(() => {});
    }
  });
});

test("una Página sin caché y sin red responde 504 del SW, no un error de red mudo", async ({
  page,
  context,
}) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulo(images);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);

    // Sin entrada en Cache Storage y con la red caída, CacheFirst lanza
    // SerwistError("no-response"). El catchHandler del SW debe convertirlo en
    // un 504 legible: sin él el <img> recibe net::ERR_FAILED sin traza.
    await context.setOffline(true);
    const status = await page.evaluate(async () => {
      try {
        const res = await fetch("/api/offline/pages/no-descargada");
        return res.status;
      } catch {
        return "network-error";
      }
    });
    expect(status).toBe(504);
    await context.setOffline(false);
  } finally {
    await images.close();
  }
});

test("la Biblioteca resume las Descargas y la pantalla muestra uso y borra la Descarga", async ({
  page,
}) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulo(images);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await descargarCapitulo(page, "academia-de-la-ascension", "capitulo-1", 1);

    // En la Biblioteca solo queda el resumen; la lista está en su pantalla (#108).
    await page.goto("/biblioteca");
    const resumen = page.getByTestId("descargas-resumen");
    await expect(resumen).toContainText("1 Capítulo · 420 B");
    await expect(page.getByTestId("descarga-capitulo-1")).toHaveCount(0);
    await resumen.click();
    await expect(page).toHaveURL(/\/descargas$/);
    await page.getByRole("button", { name: /^Academia de la Ascensión/ }).click();
    const fila = page.getByTestId("descarga-capitulo-1");
    // La Serie es el título del grupo (#52); la fila solo lleva el Capítulo.
    await expect(page.getByTestId("descargas-serie-academia-de-la-ascension")).toContainText(
      "Academia de la Ascensión",
    );
    await expect(fila).toContainText("Capítulo 1");
    await expect(fila).not.toContainText(/Listo|Manual/);
    await expect(page.getByTestId("descargas-uso")).toContainText("1 Capítulo · 420 B");

    // Una Descarga manual nunca se borra sin confirmación (offline-pwa.md):
    // el botón abre el diálogo y Cancelar deja la copia intacta.
    await fila.getByRole("button", { name: /^Borrar la Descarga/ }).click();
    const dialogo = page.getByRole("alertdialog");
    await expect(dialogo.getByRole("heading", { name: "¿Borrar esta Descarga?" })).toBeVisible();
    await dialogo.getByRole("button", { name: "Cancelar" }).click();
    await expect(fila).toHaveCount(1);
    expect((await cachedPages(page)).length).toBe(6);

    await fila.getByRole("button", { name: /^Borrar la Descarga/ }).click();
    await dialogo.getByRole("button", { name: "Borrar", exact: true }).click();
    await expect(fila).toHaveCount(0);
    await expect(page.getByText("No has descargado ningún Capítulo")).toBeVisible();
    expect(await cachedPages(page)).toEqual([]);
  } finally {
    await images.close();
  }
});

test("la pantalla de Descargas se abre sin conexión sin haberla visitado y toda la fila abre el lector (#108)", async ({
  page,
  context,
}) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulo(images);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await descargarCapitulo(page, "academia-de-la-ascension", "capitulo-1", 1);

    await images.close();
    await context.setOffline(true);
    await page.goto("/descargas");
    await expect(page.getByRole("heading", { level: 1, name: "Descargas" })).toBeVisible();
    // Una entrada por Serie, plegada; se despliega con el teclado.
    const serie = page.getByRole("button", { name: /^Academia de la Ascensión/ });
    await expect(serie).toHaveAttribute("aria-expanded", "false");
    await serie.press("Enter");
    const fila = page.getByTestId("descarga-capitulo-1");
    await expect(fila).toContainText("Capítulo 1");
    // La fila normal no repite su estado ni su origen.
    await expect(fila).not.toContainText(/Listo|Manual/);
    // Se pulsa sobre el tamaño, no sobre «Capítulo 1»: abre toda la fila.
    await fila.getByText("420 B").click();
    await expect(page.getByTestId("lector-posicion")).toContainText("Capítulo 1 · 1/6");
    await context.setOffline(false);
  } finally {
    await images.close().catch(() => {});
  }
});

test("un Capítulo Leído se distingue en Descargas también sin conexión (#108)", async ({ page, context }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulo(images);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await descargarCapitulo(page, "academia-de-la-ascension", "capitulo-1", 1);
    const marcado = await page.request.put("/api/series/academia-de-la-ascension/chapters/capitulo-1/read");
    expect(marcado.ok()).toBe(true);

    await abrirDescargas(page);
    const fila = page.getByTestId("descarga-capitulo-1");
    await expect(fila).toContainText("Leído");

    await context.setOffline(true);
    await abrirDescargas(page);
    await expect(fila).toContainText("Leído");
    await context.setOffline(false);
  } finally {
    await images.close();
  }
});

test("si las Descargas no se pueden leer no se presentan como vacías (#108)", async ({ page }) => {
  await page.addInitScript(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name: string, version?: number) => {
      if (name === "manhwa-downloads") throw new DOMException("sin acceso", "UnknownError");
      return open(name, version);
    };
  });
  await page.goto("/descargas");
  await expect(page.getByRole("heading", { name: "No se pudieron leer tus Descargas" })).toBeVisible();
  await expect(page.getByText("No has descargado ningún Capítulo")).toHaveCount(0);
});

test("un Capítulo descargado se lee cache-first incluso online", async ({ page, context }) => {
  const images = await startImageFixture();
  try {
    const { pages } = await serieConCapitulo(images);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await descargarCapitulo(page, "academia-de-la-ascension", "capitulo-1", 1);

    // Con red activa, el origen de las imágenes se bloquea: si alguna Página
    // se pidiera al hotlink fallaría. Solo Cache Storage puede servirlas.
    await context.route(/127\.0\.0\.1:\d+\/academia\//, (route) => route.abort());
    await page.goto("/series/academia-de-la-ascension/capitulo/capitulo-1");
    await expect(page.getByTestId("lector-posicion")).toContainText("Capítulo 1 · 1/6");
    await page.waitForFunction(
      () =>
        Array.from(document.querySelectorAll("figure img")).some(
          (i) => (i as HTMLImageElement).naturalWidth > 0,
        ),
      undefined,
      { timeout: 8000 },
    );
    await expect(page.getByText("No se pudo cargar la Página", { exact: false })).toHaveCount(0);
    // Las claves del proxy siguen intactas: no se volvió a descargar nada.
    const keys = await cachedPages(page);
    for (const p of pages) {
      expect(keys).toContain(`/api/offline/pages/${p.id}`);
    }
  } finally {
    await images.close();
  }
});

test("si la Fuente cambia las Páginas el Capítulo queda desactualizado y se sirve la copia local", async ({
  page,
}) => {
  const images = await startImageFixture();
  try {
    const { chapter } = await serieConCapitulo(images);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await descargarCapitulo(page, "academia-de-la-ascension", "capitulo-1", 1);

    // La Fuente añade una Página: el re-sync crea una fila con id nuevo que
    // no está en Cache Storage. Apuntarla al proxy daría un miss irrecuperable.
    await prisma.page.create({
      data: {
        chapterId: chapter.id,
        position: 6,
        sourceUrl: images.url("/academia/capitulo-1/6.png"),
      },
    });

    // El lector revalida con red y sigue sirviendo la copia local: 6 Páginas, ninguna rota.
    await page.goto("/series/academia-de-la-ascension/capitulo/capitulo-1");
    await expect(page.getByTestId("lector-posicion")).toContainText("Capítulo 1 · 1/6");
    await page.waitForFunction(
      () =>
        Array.from(document.querySelectorAll("figure img")).some(
          (i) => (i as HTMLImageElement).naturalWidth > 0,
        ),
      undefined,
      { timeout: 8000 },
    );
    await expect(page.getByText("No se pudo cargar la Página", { exact: false })).toHaveCount(0);

    // Ahora la Serie lo marca Desactualizado y se vuelve a descargar por selección.
    await page.goto("/series/academia-de-la-ascension");
    await expect(page.getByTestId("capitulo-estado-capitulo-1")).toContainText("Desactualizado", {
      timeout: 15_000,
    });
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    // La barra fija puede tapar la casilla al borde de la ventana: se centra antes de pulsar.
    const casilla = page.getByRole("checkbox", { name: /Capítulo 1$/ });
    await casilla.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await casilla.check({ force: true });
    await page.getByTestId("descarga-barra").getByRole("button", { name: "Descargar (1)" }).click();
    await expect(page.getByTestId("capitulo-estado-capitulo-1")).toContainText("Descargado", {
      timeout: 20_000,
    });
    expect((await cachedPages(page)).length).toBe(7);

    // El uso total cuenta las 7 Páginas, no solo la nueva.
    await page.goto("/descargas");
    await expect(page.getByTestId("descargas-uso")).toContainText("1 Capítulo · 490 B");
  } finally {
    await images.close();
  }
});

test("cerrar sesión purga las Descargas y el manifiesto", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulo(images);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await descargarCapitulo(page, "academia-de-la-ascension", "capitulo-1", 1);
    expect((await cachedPages(page)).length).toBe(6);

    await page.goto("/ajustes");
    await page.getByRole("button", { name: "Cerrar sesión", exact: true }).click();
    await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });

    expect(await cachedPages(page)).toEqual([]);
    const rows = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open("manhwa-downloads", 1);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const all = await new Promise<unknown[]>((resolve, reject) => {
        const req = db.transaction("chapters").objectStore("chapters").getAll();
        req.onsuccess = () => resolve(req.result as unknown[]);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return all;
    });
    expect(rows).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem("manhwa-read"))).toBeNull();
  } finally {
    await images.close();
  }
});

test("ocultar una Página deja la Descarga ya hecha como desactualizada y se sigue leyendo entera (#85)", async ({
  page,
}) => {
  const images = await startImageFixture();
  try {
    const { pages } = await serieConCapitulo(images);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await descargarCapitulo(page, "academia-de-la-ascension", "capitulo-1", 1);

    await prisma.page.update({ where: { id: pages[0].id }, data: { hidden: true } });
    await page.goto("/series/academia-de-la-ascension/capitulo/capitulo-1");
    await expect(page.getByTestId("lector-posicion")).toContainText("1/6");

    const state = () =>
      page.evaluate(
        () =>
          new Promise<string>((resolve) => {
            const open = indexedDB.open("manhwa-downloads", 1);
            open.onsuccess = () => {
              const db = open.result;
              const get = db.transaction("chapters").objectStore("chapters").getAll();
              get.onsuccess = () => {
                db.close();
                resolve((get.result[0] as { state: string }).state);
              };
            };
          }),
      );
    await expect.poll(state).toBe("desactualizado");
    expect(await cachedPages(page)).toContain(`/api/offline/pages/${pages[0].id}`);
  } finally {
    await images.close();
  }
});
