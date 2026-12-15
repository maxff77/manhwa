import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { lastEmailTo, linkFrom, signUp } from "./support/auth";
import { startImageFixture, type ImageFixture } from "./support/images";
import { seedSeries } from "./support/seed";

// Descargar Capítulos por selección desde la Serie (#51, padre #50). Mismo
// seam que downloads.spec.ts: la app corriendo sobre el build, con el service
// worker permitido y la sesión viviendo en la pestaña.
test.use({ serviceWorkers: "allow" });

const PASSWORD = "contrasena-larga-123";
const SERIE = "/series/academia-de-la-ascension";

/** Serie con `count` Capítulos de 2 Páginas cada uno, servidas por el fixture local. */
async function serieConCapitulos(images: ImageFixture, count: number) {
  const serie = await seedSeries();
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.seriesSource.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" },
  });
  const chapters = [];
  for (let n = 1; n <= count; n++) {
    const chapter = await prisma.chapter.create({
      data: {
        seriesId: serie.id,
        sourceId: source.id,
        externalId: `capitulo-${n}`,
        number: n,
        publishedAt: new Date(`2026-01-${String(n).padStart(2, "0")}T12:00:00.000Z`),
      },
    });
    await Promise.all(
      [0, 1].map((position) =>
        prisma.page.create({
          data: {
            chapterId: chapter.id,
            position,
            sourceUrl: images.url(`/academia/capitulo-${n}/${position}.png`),
          },
        }),
      ),
    );
    chapters.push(chapter);
  }
  return { serie, chapters };
}

/** La sesión vive en la pestaña (ver downloads.spec.ts). */
async function entrar(page: import("@playwright/test").Page) {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  expect((await signUp(page.request, input)).status()).toBe(200);
  const url = linkFrom(await lastEmailTo(page.request, input.email));
  expect((await page.goto(url))?.status()).toBe(200);
}

test("Seleccionar entra y sale del modo y la barra cuenta solo los marcados", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 3);
    await entrar(page);
    await page.goto(SERIE);

    // Fuera del modo no hay casillas ni barra.
    await expect(page.getByTestId("descarga-barra")).toHaveCount(0);
    await expect(page.getByRole("checkbox")).toHaveCount(0);

    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    const barra = page.getByTestId("descarga-barra");
    await expect(barra).toBeVisible();
    await expect(barra.getByRole("button", { name: "Descargar (0)" })).toBeDisabled();
    await expect(page.getByRole("checkbox")).toHaveCount(3);

    // El input de HeroUI queda oculto bajo su etiqueta: el Usuario toca la
    // casilla (la etiqueta), así que se pulsa sin la comprobación de solapado.
    await page.getByRole("checkbox", { name: /Capítulo 1$/ }).check({ force: true });
    await page.getByRole("checkbox", { name: /Capítulo 2$/ }).check({ force: true });
    await expect(barra.getByRole("button", { name: "Descargar (2)" })).toBeEnabled();

    // Cancelar sale del modo y la lista vuelve a ser la de siempre.
    await barra.getByRole("button", { name: "Cancelar" }).click();
    await expect(barra).toHaveCount(0);
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await expect(page.getByTestId("capitulo-capitulo-1")).toBeVisible();
  } finally {
    await images.close();
  }
});

test("sin sesión no aparece Seleccionar", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 2);
    await page.goto(SERIE);
    await expect(page.getByRole("heading", { level: 2, name: /Capítulos/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Seleccionar", exact: true })).toHaveCount(0);
  } finally {
    await images.close();
  }
});

/** Espera a que el SW controle la página (como downloads.spec.ts). */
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

test("descarga en orden de lectura y una automática seleccionada pasa a manual", async ({
  page,
}) => {
  const images = await startImageFixture();
  try {
    const { chapters } = await serieConCapitulos(images, 3);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    // Una Precarga automática ya hecha del Capítulo 2, sembrada en el manifiesto local.
    const dos = chapters[1];
    await page.evaluate(async (chapterId) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open("manhwa-downloads", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("chapters", { keyPath: "chapterId" });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("chapters", "readwrite");
        tx.objectStore("chapters").put({
          chapterId,
          slug: "academia-de-la-ascension",
          externalId: "capitulo-2",
          seriesTitle: "Academia de la Ascensión",
          number: 2,
          pages: [],
          state: "listo",
          done: 0,
          bytes: 0,
          origin: "auto",
          updatedAt: Date.now(),
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    }, dos.id);

    const asked: string[] = [];
    page.on("request", (request) => {
      const match = /\/chapters\/([^/]+)\/pages$/.exec(new URL(request.url()).pathname);
      if (match) asked.push(match[1]);
    });

    await page.goto(SERIE);
    await expect(page.getByTestId("capitulo-estado-capitulo-2")).toContainText("Automática");
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    // Se marcan al revés: la descarga sigue el orden de lectura, no el de marcado.
    for (const n of [3, 2, 1]) {
      await page.getByRole("checkbox", { name: new RegExp(`Capítulo ${n}$`) }).check({ force: true });
    }
    const barra = page.getByTestId("descarga-barra");
    // La automática es seleccionable y cuenta como pendiente.
    await barra.getByRole("button", { name: "Descargar (3)" }).click();

    for (const n of [1, 2, 3]) {
      await expect(page.getByTestId(`capitulo-estado-capitulo-${n}`)).toContainText("Descargado", {
        timeout: 20_000,
      });
    }
    expect(asked).toEqual(["capitulo-1", "capitulo-2", "capitulo-3"]);

    // Ahora está en Descargas como manual.
    await page.goto("/biblioteca#descargas");
    await expect(page.getByTestId("descarga-capitulo-2")).toContainText("Manual");
  } finally {
    await images.close();
  }
});

test("descarga los Capítulos marcados con su estado y los ya descargados quedan inactivos y fuera del contador", async ({
  page,
}) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 3);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await page.goto(SERIE);

    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    await page.getByRole("checkbox", { name: /Capítulo 1$/ }).check({ force: true });
    await page.getByRole("checkbox", { name: /Capítulo 2$/ }).check({ force: true });
    const barra = page.getByTestId("descarga-barra");
    await barra.getByRole("button", { name: "Descargar (2)" }).click();

    // El estado de cada Capítulo sale del manifiesto local, no de la Fuente.
    await expect(page.getByTestId("capitulo-estado-capitulo-1")).toContainText("Descargado", {
      timeout: 20_000,
    });
    await expect(page.getByTestId("capitulo-estado-capitulo-2")).toContainText("Descargado", {
      timeout: 20_000,
    });
    await expect(page.getByTestId("capitulo-estado-capitulo-3")).toHaveCount(0);
    // Terminada la cola la barra sale sola del modo.
    await expect(barra).toHaveCount(0);

    // Segunda selección: lo ya descargado (manual) queda marcado e inactivo.
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    await expect(page.getByRole("checkbox", { name: /Capítulo 1$/ })).toBeDisabled();
    await expect(page.getByRole("checkbox", { name: /Capítulo 2$/ })).toBeDisabled();
    await page.getByRole("checkbox", { name: /Capítulo 3$/ }).check({ force: true });
    await expect(barra.getByRole("button", { name: "Descargar (1)" })).toBeEnabled();
  } finally {
    await images.close();
  }
});

test("Descargas agrupa por Serie y Borrar todo de esta Serie pide confirmación y solo borra esa Serie", async ({
  page,
}) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 2);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await page.goto(SERIE);
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    await page.getByRole("checkbox", { name: /Capítulo 1$/ }).check({ force: true });
    await page.getByRole("checkbox", { name: /Capítulo 2$/ }).check({ force: true });
    await page.getByTestId("descarga-barra").getByRole("button", { name: "Descargar (2)" }).click();
    await expect(page.getByTestId("capitulo-estado-capitulo-2")).toContainText("Descargado", {
      timeout: 20_000,
    });

    // Otra Serie con una Descarga manual sembrada en el manifiesto local.
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open("manhwa-downloads", 1);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("chapters", "readwrite");
        tx.objectStore("chapters").put({
          chapterId: "otra-1",
          slug: "otra-serie",
          externalId: "otra-capitulo-1",
          seriesTitle: "Otra Serie",
          number: 1,
          pages: [{ id: "otra-p1", position: 0 }],
          state: "listo",
          done: 0,
          bytes: 0,
          origin: "manual",
          updatedAt: Date.now(),
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });
    const cached = () =>
      page.evaluate(async () => (await (await caches.open("offline-pages")).keys()).length);
    // Una Página de la otra Serie en Cache Storage: borrar la primera no debe tocarla.
    await page.evaluate(async () => {
      const cache = await caches.open("offline-pages");
      await cache.put("/api/offline/pages/otra-p1", new Response("x"));
    });
    expect(await cached()).toBe(5);

    await page.goto("/biblioteca#descargas");
    const grupo = page.getByTestId("descargas-serie-academia-de-la-ascension");
    const otra = page.getByTestId("descargas-serie-otra-serie");
    await expect(grupo).toContainText("Academia de la Ascensión");
    await expect(grupo.getByTestId("descarga-capitulo-1")).toBeVisible();
    await expect(grupo.getByTestId("descarga-capitulo-2")).toBeVisible();
    await expect(otra.getByTestId("descarga-otra-capitulo-1")).toBeVisible();

    // Confirmación: Cancelar no borra nada.
    await grupo.getByRole("button", { name: /^Borrar todo de esta Serie/ }).click();
    const dialogo = page.getByRole("alertdialog");
    await expect(dialogo.getByRole("heading", { name: "¿Borrar todo de esta Serie?" })).toBeVisible();
    await dialogo.getByRole("button", { name: "Cancelar" }).click();
    await expect(grupo.getByTestId("descarga-capitulo-1")).toBeVisible();
    expect(await cached()).toBe(5);

    // Confirmar borra los Capítulos de esa Serie y sus Páginas; la otra Serie queda.
    await grupo.getByRole("button", { name: /^Borrar todo de esta Serie/ }).click();
    await dialogo.getByRole("button", { name: "Borrar", exact: true }).click();
    await expect(grupo).toHaveCount(0);
    await expect(otra.getByTestId("descarga-otra-capitulo-1")).toBeVisible();
    expect(await cached()).toBe(1);
  } finally {
    await images.close();
  }
});
