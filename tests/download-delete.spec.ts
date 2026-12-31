import type { Page, Route } from "@playwright/test";

import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { lastEmailTo, linkFrom, signUp } from "./support/auth";
import { abrirDescargas, accionDeFila } from "./support/descargar";
import { startImageFixture, type ImageFixture } from "./support/images";
import { seedSeries } from "./support/seed";

// Borrar y cancelar con la descarga en marcha (#110). Sin service worker: así
// `page.route` ve las peticiones de Páginas y la prueba puede frenarlas.
test.use({ viewport: { width: 1280, height: 900 } });

const SERIE = "/series/academia-de-la-ascension";

async function serieConCapitulos(images: ImageFixture, count: number) {
  const serie = await seedSeries();
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.seriesSource.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" },
  });
  for (let n = 1; n <= count; n++) {
    const chapter = await prisma.chapter.create({
      data: {
        seriesId: serie.id,
        sourceId: source.id,
        externalId: `capitulo-${n}`,
        number: n,
        publishedAt: new Date(`2026-01-0${n}T12:00:00.000Z`),
      },
    });
    await prisma.page.createMany({
      data: [0, 1].map((position) => ({
        chapterId: chapter.id,
        position,
        sourceUrl: images.url(`/academia/capitulo-${n}/${position}.png`),
      })),
    });
  }
}

async function entrar(page: Page) {
  const input = { email: "ana@example.com", password: "contrasena-larga-123", username: "ana_lectora" };
  expect((await signUp(page.request, input)).status()).toBe(200);
  const url = linkFrom(await lastEmailTo(page.request, input.email));
  expect((await page.goto(url))?.status()).toBe(200);
}

/**
 * Deja pasar las primeras `libres` peticiones de Páginas y retiene las demás
 * hasta `soltar()`.
 */
async function frenarPaginas(page: Page, libres = 0) {
  const held: Route[] = [];
  let seen = 0;
  let open = false;
  await page.route("**/api/offline/pages/**", async (route) => {
    if (open || seen++ < libres) return route.continue();
    held.push(route);
  });
  return {
    retenidas: () => held.length,
    soltar: async () => {
      open = true;
      // Una petición que la app ya cortó no se puede continuar.
      await Promise.all(held.splice(0).map((route) => route.continue().catch(() => {})));
    },
  };
}

async function pedirTodos(page: Page, count: number) {
  await page.goto(SERIE);
  await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
  await page.getByRole("button", { name: "Todos", exact: true }).click();
  await page.getByTestId("descarga-barra").getByRole("button", { name: `Descargar (${count})` }).click();
}

/** Va a Descargas sin recargar (la Cola sigue viva) y despliega la Serie. */
async function irADescargas(page: Page) {
  await page.getByRole("banner").getByRole("link", { name: "Biblioteca" }).first().click();
  await page.getByTestId("descargas-resumen").click();
  await page.getByRole("button", { name: /^Academia de la Ascensión/ }).click();
}

/** Lo que queda en el dispositivo: registros, Cola guardada y Páginas. */
function dispositivo(page: Page) {
  return page.evaluate(async () => {
    const all = (name: string, store: string) =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open(name);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const keys = db.transaction(store).objectStore(store).getAll();
          keys.onsuccess = () => {
            db.close();
            resolve((keys.result as Array<{ externalId: string }>).map((r) => r.externalId).sort());
          };
        };
      });
    return {
      descargas: await all("manhwa-downloads", "chapters"),
      cola: await all("manhwa-download-queue", "queue"),
      paginas: (await (await caches.open("offline-pages")).keys()).length,
    };
  });
}

test("quitar un Capítulo que se está descargando no lo revive", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 1);
    await entrar(page);
    const paginas = await frenarPaginas(page);
    await pedirTodos(page, 1);
    await expect.poll(paginas.retenidas).toBe(2);

    await irADescargas(page);
    await accionDeFila(page, "capitulo-1", "Cancelar");
    await expect(page.getByTestId("descarga-capitulo-1")).toHaveCount(0);

    await paginas.soltar();
    await page.waitForTimeout(2000);
    await expect(page.getByTestId("descarga-capitulo-1")).toHaveCount(0);
    expect(await dispositivo(page)).toEqual({ descargas: [], cola: [], paginas: 0 });
  } finally {
    await images.close();
  }
});

test("Borrar todo de una Serie con descargas pendientes no vuelve a llenarla", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 3);
    await entrar(page);
    // El 1 termina, el 2 queda en curso y el 3 espera su turno, aún sin registro.
    const paginas = await frenarPaginas(page, 2);
    await pedirTodos(page, 3);
    await expect.poll(paginas.retenidas).toBe(2);

    await irADescargas(page);
    await page.getByRole("button", { name: /^Borrar todo de esta Serie/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Borrar", exact: true }).click();
    await expect(page.getByText("No has descargado ningún Capítulo")).toBeVisible();

    await paginas.soltar();
    await page.waitForTimeout(2000);
    await expect(page.getByText("No has descargado ningún Capítulo")).toBeVisible();
    expect(await dispositivo(page)).toEqual({ descargas: [], cola: [], paginas: 0 });
    // La Cola quedó vacía: no hay aviso global colgado.
    await expect(page.getByTestId("cola-avance")).toHaveText("");
  } finally {
    await images.close();
  }
});

test("cancelar el Capítulo en curso desde su fila lo quita y la Cola sigue con el siguiente", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 2);
    await entrar(page);
    const paginas = await frenarPaginas(page);
    await pedirTodos(page, 2);
    await expect.poll(paginas.retenidas).toBe(2);

    await irADescargas(page);
    const fila = page.getByTestId("descarga-capitulo-1");
    // Borrar no está a la vista en la fila: vive en su menú.
    await expect(fila.getByRole("button", { name: /Borrar/ })).toHaveCount(0);
    await fila.getByRole("button", { name: /^Acciones de / }).click();
    // Cancelar no pide confirmación: no hay copia que perder.
    await page.getByRole("menuitem", { name: "Cancelar" }).click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(fila).toHaveCount(0);

    await paginas.soltar();
    await expect(page.getByTestId("descarga-capitulo-2")).toContainText("B");
    await expect(page.getByTestId("descarga-capitulo-2")).not.toContainText(/Pendiente|Descargando|Error/);
    await expect(fila).toHaveCount(0);
    expect(await dispositivo(page)).toEqual({ descargas: ["capitulo-2"], cola: [], paginas: 2 });
  } finally {
    await images.close();
  }
});

test("una Descarga automática se borra sin confirmar; la Serie con alguna manual sí confirma", async ({ page }) => {
  await entrar(page);
  await page.goto("/descargas");
  // La pantalla ya abrió la base: se puede sembrar el manifiesto local.
  await expect(page.getByText("No has descargado ningún Capítulo")).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("manhwa-downloads");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction("chapters", "readwrite");
          for (const [n, origin] of [[1, "auto"], [2, "manual"], [3, "auto"]] as const) {
            tx.objectStore("chapters").put({
              chapterId: `c${n}`,
              slug: "academia-de-la-ascension",
              externalId: `capitulo-${n}`,
              seriesTitle: "Academia de la Ascensión",
              number: n,
              pages: [],
              state: "listo",
              done: 0,
              bytes: 0,
              origin,
              updatedAt: Date.now(),
            });
          }
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
        };
      }),
  );
  await abrirDescargas(page);

  await accionDeFila(page, "capitulo-1", "Borrar");
  await expect(page.getByTestId("descarga-capitulo-1")).toHaveCount(0);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);

  // Queda una manual y una automática: borrar la Serie pregunta.
  await page.getByRole("button", { name: /^Borrar todo de esta Serie/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByTestId("descarga-capitulo-2")).toBeVisible();

  // Sin ninguna manual, ya no.
  await accionDeFila(page, "capitulo-2", "Borrar");
  await page.getByRole("alertdialog").getByRole("button", { name: "Borrar", exact: true }).click();
  await expect(page.getByTestId("descarga-capitulo-2")).toHaveCount(0);
  await page.getByRole("button", { name: /^Borrar todo de esta Serie/ }).click();
  await expect(page.getByText("No has descargado ningún Capítulo")).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
});
