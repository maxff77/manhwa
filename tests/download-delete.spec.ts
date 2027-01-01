import { expect, test } from "./support/db";
import { dispositivo, entrar, frenarPaginas, irADescargas, pedirTodos, serieConCapitulos } from "./support/carreras";
import { abrirDescargas, accionDeFila } from "./support/descargar";
import { startImageFixture } from "./support/images";

// Borrar y cancelar con la descarga en marcha (#110). Sin service worker: así
// `page.route` ve las peticiones de Páginas y la prueba puede frenarlas.
test.use({ viewport: { width: 1280, height: 900 } });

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
