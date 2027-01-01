import type { Page } from "@playwright/test";

import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { dispositivo, entrar, frenarPaginas, irADescargas, pedirTodos, SERIE, serieConCapitulos } from "./support/carreras";
import { abrirDescargas, accionDeFila, sembrarDescargas } from "./support/descargar";
import { startImageFixture } from "./support/images";

// Carreras y salidas de la revisión de #106. Sin service worker: así `page.route` frena las peticiones.
test.use({ viewport: { width: 1280, height: 900 } });

const idDe = async (n: number) =>
  (await prisma.chapter.findFirstOrThrow({ where: { externalId: `capitulo-${n}` } })).id;

/** Abre Descargas con la Precarga encendida y retenida en la lista de Páginas del Capítulo 2. */
async function precargaRetenida(page: Page) {
  const chapter = await prisma.chapter.findFirstOrThrow({ where: { externalId: "capitulo-1" } });
  const user = await prisma.user.findFirstOrThrow();
  await prisma.progress.create({
    data: { userId: user.id, seriesId: chapter.seriesId, chapterId: chapter.id, page: 1 },
  });
  let soltar = () => {};
  const retenida = new Promise<void>((resolve) => (soltar = resolve));
  let pedida = false;
  await page.route("**/api/series/*/chapters/capitulo-2/pages", async (route) => {
    pedida = true;
    await retenida;
    await route.continue();
  });
  await page.addInitScript(() => {
    localStorage.setItem("manhwa-preload", "1");
    Object.defineProperty(navigator, "connection", { value: { type: "wifi" }, configurable: true });
  });
  await abrirDescargas(page);
  await expect.poll(() => pedida).toBe(true);
  return { soltar };
}

for (const [caso, n, borrar] of [
  ["Borrar todo de la Serie", 1, (page: Page) => page.getByRole("button", { name: /^Borrar todo de esta Serie/ }).click()],
  ["borrar el Capítulo que reintenta", 2, (page: Page) => accionDeFila(page, "capitulo-2", "Borrar")],
] as const) {
  test(`una Precarga en vuelo no revive lo borrado: ${caso}`, async ({ page }) => {
    const images = await startImageFixture();
    try {
      await serieConCapitulos(images, 2);
      await entrar(page);
      await sembrarDescargas(page, [{ n, state: n === 1 ? "listo" : "error", origin: "auto", chapterId: await idDe(n) }]);
      const { soltar } = await precargaRetenida(page);

      await borrar(page);
      await expect(page.getByText("No has descargado ningún Capítulo")).toBeVisible();
      soltar();
      await page.waitForTimeout(2000);
      expect(await dispositivo(page)).toEqual({ descargas: [], cola: [], paginas: 0 });
    } finally {
      await images.close();
    }
  });
}

test("«Cancelar» pulsado mientras se escribe la copia completa no la borra", async ({ page }) => {
  const images = await startImageFixture();
  try {
    // Retiene la relectura de la pantalla y la salida de la Cola: la fila sigue diciendo «Descargando».
    await page.addInitScript(() => {
      const w = window as unknown as { gate?: Promise<void> | null };
      for (const [store, method] of [["chapters", "getAll"], ["queue", "delete"]] as const) {
        const proto = IDBObjectStore.prototype as unknown as Record<string, (...args: unknown[]) => IDBRequest>;
        const original = proto[method];
        proto[method] = function (this: IDBObjectStore, ...args: unknown[]) {
          const real = original.apply(this, args);
          const gate = w.gate;
          if (this.name !== store || !gate) return real;
          const held = {} as { result: unknown; onsuccess?: () => void };
          real.onsuccess = () =>
            void gate.then(() => {
              held.result = real.result;
              held.onsuccess?.();
            });
          return held as unknown as IDBRequest;
        };
      }
    });
    await serieConCapitulos(images, 1);
    await entrar(page);
    const paginas = await frenarPaginas(page);
    await pedirTodos(page, 1);
    await expect.poll(paginas.retenidas).toBe(2);
    await irADescargas(page);
    const fila = page.getByTestId("descarga-capitulo-1");
    await expect(fila).toContainText("Descargando");

    await page.evaluate(() => {
      const w = window as unknown as { gate: Promise<void>; abrir: () => void };
      w.gate = new Promise<void>((resolve) => (w.abrir = resolve));
    });
    await paginas.soltar();
    const chapterId = await idDe(1);
    await expect
      .poll(() =>
        page.evaluate(
          (id) =>
            new Promise<string>((resolve) => {
              const open = indexedDB.open("manhwa-downloads");
              open.onsuccess = () => {
                const get = open.result.transaction("chapters").objectStore("chapters").get(id);
                get.onsuccess = () => {
                  open.result.close();
                  resolve(get.result.state);
                };
              };
            }),
          chapterId,
        ),
      )
      .toBe("listo");
    await accionDeFila(page, "capitulo-1", "Cancelar");
    await page.evaluate(() => {
      const w = window as unknown as { gate: null; abrir: () => void };
      w.gate = null;
      w.abrir();
    });

    await page.waitForTimeout(1500);
    expect(await dispositivo(page)).toEqual({ descargas: ["capitulo-1"], cola: [], paginas: 2 });
  } finally {
    await images.close();
  }
});

test("lo que espera turno en la Cola tiene fila y «Cancelar»", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 3);
    await entrar(page);
    const paginas = await frenarPaginas(page);
    await pedirTodos(page, 3);
    await expect.poll(paginas.retenidas).toBe(2);
    await irADescargas(page);

    const tercero = page.getByTestId("descarga-capitulo-3");
    await expect(tercero).toContainText("Pendiente");
    await accionDeFila(page, "capitulo-3", "Cancelar");
    await expect(tercero).toHaveCount(0);

    await paginas.soltar();
    await expect.poll(() => dispositivo(page)).toEqual({ descargas: ["capitulo-1", "capitulo-2"], cola: [], paginas: 4 });
  } finally {
    await images.close();
  }
});

test("un reintento en espera ofrece «Cancelar» y conserva su Error", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 2);
    await entrar(page);
    await sembrarDescargas(page, [
      { n: 1, state: "error", chapterId: await idDe(1) },
      { n: 2, state: "error", chapterId: await idDe(2) },
    ]);
    const paginas = await frenarPaginas(page);
    await abrirDescargas(page);
    await page.getByRole("button", { name: /^Reintentar la Descarga.*Capítulo 1$/ }).click();
    await expect.poll(paginas.retenidas).toBe(2);
    await page.getByRole("button", { name: /^Reintentar la Descarga.*Capítulo 2$/ }).click();

    await accionDeFila(page, "capitulo-2", "Cancelar");
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await paginas.soltar();
    await expect(page.getByTestId("descarga-capitulo-1")).not.toContainText(/Pendiente|Descargando|Error/);
    await expect(page.getByTestId("descarga-capitulo-2")).toContainText("Error");
    await expect.poll(async () => (await dispositivo(page)).paginas).toBe(2);
  } finally {
    await images.close();
  }
});
