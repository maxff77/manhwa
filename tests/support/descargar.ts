import { expect, type Page } from "@playwright/test";

/**
 * Descarga un Capítulo como lo hace el Usuario desde #50: abre la Serie,
 * entra en «Seleccionar», marca el Capítulo y pulsa «Descargar (1)». La
 * sesión y el service worker ya deben estar listos en la pestaña.
 */
export async function descargarCapitulo(
  page: Page,
  slug: string,
  externalId: string,
  number: number,
) {
  await page.goto(`/series/${slug}`);
  await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
  // El input de HeroUI queda oculto bajo su etiqueta: se pulsa sin la comprobación de solapado.
  // La barra fija puede tapar la casilla si queda al borde de la ventana: se centra antes de pulsar.
  const casilla = page.getByRole("checkbox", { name: new RegExp(`Capítulo ${number}$`) });
  await casilla.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await casilla.check({ force: true });
  await page.getByTestId("descarga-barra").getByRole("button", { name: "Descargar (1)" }).click();
  await expect(page.getByTestId(`capitulo-estado-${externalId}`)).toContainText("Descargado", {
    timeout: 20_000,
  });
}

/** Abre la pantalla de Descargas y despliega todas las Series (#108). */
export async function abrirDescargas(page: Page) {
  await page.goto("/descargas");
  const series = page.getByTestId(/^descargas-serie-/);
  await expect(series.first()).toBeVisible();
  const plegadas = series.getByRole("heading").locator('button[aria-expanded="false"]');
  while ((await plegadas.count()) > 0) await plegadas.first().click();
}

/** Elige una acción del menú «⋮» de una fila de Descargas (#110). */
export async function accionDeFila(page: Page, externalId: string, accion: "Borrar" | "Cancelar") {
  await page.getByTestId(`descarga-${externalId}`).getByRole("button", { name: /^Acciones de / }).click();
  await page.getByRole("menuitem", { name: accion }).click();
}

/** Deja en el dispositivo registros sin descarga viva, como quedan al cerrar la app. */
export async function sembrarDescargas(
  page: Page,
  rows: Array<{ n: number; state: string; origin?: "manual" | "auto"; reason?: string; chapterId?: string }>,
) {
  await page.goto("/descargas");
  // La pantalla ya abrió la base: se puede escribir el manifiesto local.
  await expect(page.getByText("No has descargado ningún Capítulo")).toBeVisible();
  await page.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("manhwa-downloads");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction("chapters", "readwrite");
          for (const { n, state, origin = "manual", reason, chapterId = `c${n}` } of rows) {
            tx.objectStore("chapters").put({
              chapterId,
              slug: "academia-de-la-ascension",
              externalId: `capitulo-${n}`,
              seriesTitle: "Academia de la Ascensión",
              number: n,
              pages: [],
              state,
              done: 0,
              bytes: 0,
              origin,
              reason,
              updatedAt: Date.now(),
            });
          }
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
        };
      }),
    rows,
  );
}
