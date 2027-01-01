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
