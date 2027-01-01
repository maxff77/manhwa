import type { Page } from "@playwright/test";

import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { dispositivo, entrar, frenarPaginas, irADescargas, pedirTodos, SERIE, serieConCapitulos } from "./support/carreras";
import { abrirDescargas, accionDeFila, sembrarDescargas } from "./support/descargar";
import { startImageFixture, type ImageFixture } from "./support/images";

// Cada estado de Descarga con su salida (#111). Sin service worker, como las
// pruebas de borrado: así `page.route` ve las peticiones de Páginas.
test.use({ viewport: { width: 1280, height: 900 } });

/** Descarga el Capítulo 1 (2 Páginas), la Fuente suma una y el lector lo nota. */
async function dejarDesactualizado(page: Page, images: ImageFixture) {
  await pedirTodos(page, 1);
  await expect(page.getByTestId("capitulo-estado-capitulo-1")).toContainText("Descargado", { timeout: 20_000 });
  const chapter = await prisma.chapter.findFirstOrThrow({ where: { externalId: "capitulo-1" } });
  await prisma.page.create({
    data: { chapterId: chapter.id, position: 2, sourceUrl: images.url("/academia/capitulo-1/2.png") },
  });
  await page.goto(`${SERIE}/capitulo/capitulo-1`);
  await page.goto(SERIE);
  await expect(page.getByTestId("capitulo-estado-capitulo-1")).toContainText("Desactualizado");
}

test("cancelar mientras se vuelve a bajar una manual desactualizada conserva la copia", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 1);
    await entrar(page);
    await dejarDesactualizado(page, images);
    const paginas = await frenarPaginas(page);
    await pedirTodos(page, 1);
    await expect.poll(paginas.retenidas).toBe(1);

    await irADescargas(page);
    await accionDeFila(page, "capitulo-1", "Cancelar");

    const fila = page.getByTestId("descarga-capitulo-1");
    await expect(fila).not.toContainText("Actualizando");
    await expect(fila).toContainText("Desactualizado");
    await paginas.soltar();
    await expect.poll(() => dispositivo(page)).toEqual({ descargas: ["capitulo-1"], cola: [], paginas: 2 });
  } finally {
    await images.close();
  }
});

test("cancelar una Descarga manual interrumpida pide confirmación", async ({ page }) => {
  await entrar(page);
  await sembrarDescargas(page, [{ n: 1, state: "descargando" }]);
  await abrirDescargas(page);

  await accionDeFila(page, "capitulo-1", "Cancelar");
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByTestId("descarga-capitulo-1")).toBeVisible();
});

test("un Capítulo interrumpido se dice interrumpido y Reanudar lo termina", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 1);
    await entrar(page);
    const { id } = await prisma.chapter.findFirstOrThrow({ where: { externalId: "capitulo-1" } });
    await sembrarDescargas(page, [{ n: 1, state: "descargando", chapterId: id }]);
    await abrirDescargas(page);
    const fila = page.getByTestId("descarga-capitulo-1");
    await expect(fila).toContainText("Interrumpido");

    await fila.getByRole("button", { name: /^Reanudar la Descarga/ }).click();

    await expect(fila).not.toContainText(/Interrumpido|Pendiente|Descargando|Error/);
    await expect(fila.getByRole("button", { name: /^Reanudar/ })).toHaveCount(0);
    expect(await dispositivo(page)).toEqual({ descargas: ["capitulo-1"], cola: [], paginas: 2 });
  } finally {
    await images.close();
  }
});

test("Actualizar baja la copia nueva; si falla dice por qué y la anterior sigue", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 1);
    await entrar(page);
    await dejarDesactualizado(page, images);
    await abrirDescargas(page);
    const fila = page.getByTestId("descarga-capitulo-1");
    const actualizar = fila.getByRole("button", { name: /^Actualizar la Descarga/ });

    await page.route("**/api/offline/pages/**", (route) => route.abort());
    await actualizar.click();
    await expect(fila).toContainText("Desactualizado · Falló la red");
    await expect(page.getByText("1 Capítulo no se pudo descargar")).toBeVisible();
    expect(await dispositivo(page)).toEqual({ descargas: ["capitulo-1"], cola: [], paginas: 2 });

    await page.unroute("**/api/offline/pages/**");
    await actualizar.click();
    await expect(fila).not.toContainText(/Desactualizado|Actualizando|Falló/);
    await expect(actualizar).toHaveCount(0);
    expect(await dispositivo(page)).toEqual({ descargas: ["capitulo-1"], cola: [], paginas: 3 });
  } finally {
    await images.close();
  }
});

test("Reintentar dice si volvió a fallar la Fuente o la red", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 1);
    await entrar(page);
    await page.route("**/api/offline/pages/**", (route) => route.fulfill({ status: 502 }));
    await pedirTodos(page, 1);
    await expect(page.getByTestId("capitulo-estado-capitulo-1")).toContainText("Error");
    await abrirDescargas(page);
    const fila = page.getByTestId("descarga-capitulo-1");
    await expect(fila).toContainText("Error · Falló la Fuente");

    await page.route("**/api/series/*/chapters/*/pages", (route) => route.abort());
    await fila.getByRole("button", { name: /^Reintentar la Descarga/ }).click();
    await expect(fila).toContainText("Error · Falló la red");
    await expect(page.getByText("1 Capítulo no se pudo descargar")).toBeVisible();
  } finally {
    await images.close();
  }
});

test("sin espacio, el error lleva desde la Serie a liberar espacio en Descargas", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 1);
    await entrar(page);
    await page.addInitScript(() => {
      const put = Cache.prototype.put;
      Cache.prototype.put = function (request, response) {
        if (String(request).includes("/api/offline/pages/")) {
          return Promise.reject(new DOMException("llena", "QuotaExceededError"));
        }
        return put.call(this, request, response);
      };
    });
    await pedirTodos(page, 1);

    await page.getByRole("link", { name: /liberar espacio/ }).click();
    await expect(page).toHaveURL(/\/descargas$/);
    await page.getByRole("button", { name: /^Academia de la Ascensión/ }).click();
    await expect(page.getByTestId("descarga-capitulo-1")).toContainText("Error · Sin espacio");
    await expect(page.getByTestId("descargas-sin-espacio")).toContainText("Borra");
  } finally {
    await images.close();
  }
});

test("un Error antiguo sin causa se muestra genérico con Reintentar", async ({ page }) => {
  await entrar(page);
  await sembrarDescargas(page, [{ n: 1, state: "error" }]);
  await abrirDescargas(page);
  const fila = page.getByTestId("descarga-capitulo-1");
  await expect(fila).toContainText("Error · 0 B");
  await expect(fila.getByRole("button", { name: /^Reintentar la Descarga/ })).toBeVisible();
});
