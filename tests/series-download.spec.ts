import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { lastEmailTo, linkFrom, signUp } from "./support/auth";
import { startImageFixture, type ImageFixture } from "./support/images";
import { seedSeries } from "./support/seed";
import { abrirDescargas } from "./support/descargar";

// Descargar Capítulos por selección desde la Serie (#51, padre #50). Mismo
// seam que downloads.spec.ts: la app corriendo sobre el build, con el service
// worker permitido y la sesión viviendo en la pestaña.
// Alto de ventana: con la fila de atajos la primera casilla queda bajo la barra fija a 720 px.
test.use({ serviceWorkers: "allow", viewport: { width: 1280, height: 900 } });

const PASSWORD = "contrasena-larga-123";
const SERIE = "/series/academia-de-la-ascension";

/**
 * Serie con `count` Capítulos de 2 Páginas cada uno, servidas por el fixture local.
 * Los números de `rotos` apuntan a Páginas que responden 404 (descarga fallida, #55).
 */
async function serieConCapitulos(
  images: ImageFixture,
  count: number,
  rotos: number[] = [],
  lentos: number[] = [],
) {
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
            sourceUrl: images.url(
              `/${rotos.includes(n) ? "roto" : lentos.includes(n) ? "lento" : "academia"}/capitulo-${n}/${position}.png`,
            ),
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

/** Siembra un registro en el manifiesto local de Descargas (IndexedDB). */
async function seedDownload(
  page: import("@playwright/test").Page,
  record: Record<string, unknown>,
) {
  await page.evaluate(async (row) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("manhwa-downloads", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("chapters", { keyPath: "chapterId" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("chapters", "readwrite");
      tx.objectStore("chapters").put(row);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, record);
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
    await seedDownload(page, {
      chapterId: dos.id,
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
    await abrirDescargas(page);
    await expect(page.getByTestId("descarga-capitulo-2")).toBeVisible();
    await expect(page.getByTestId("descarga-capitulo-2")).not.toContainText("Automática");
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
    await seedDownload(page, {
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
    const cached = () =>
      page.evaluate(async () => (await (await caches.open("offline-pages")).keys()).length);
    // Una Página de la otra Serie en Cache Storage: borrar la primera no debe tocarla.
    await page.evaluate(async () => {
      const cache = await caches.open("offline-pages");
      await cache.put("/api/offline/pages/otra-p1", new Response("x"));
    });
    expect(await cached()).toBe(5);

    await abrirDescargas(page);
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

test("un Capítulo que falla queda en Error, la cola sigue y al final avisa de cuántos fallaron", async ({
  page,
}) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 3, [2]);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await page.goto(SERIE);
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    await page.getByRole("button", { name: "Todos", exact: true }).click();
    await page.getByTestId("descarga-barra").getByRole("button", { name: "Descargar (3)" }).click();

    // El fallo del 2 no detiene la cola: el 1 y el 3 se descargan.
    for (const n of [1, 3]) {
      await expect(page.getByTestId(`capitulo-estado-capitulo-${n}`)).toContainText("Descargado", {
        timeout: 20_000,
      });
    }
    await expect(page.getByTestId("capitulo-estado-capitulo-2")).toContainText("Error");
    // Al terminar se avisa de cuántos fallaron.
    await expect(page.getByText("1 Capítulo no se pudo descargar")).toBeVisible();
  } finally {
    await images.close();
  }
});

test("Reintentar en la Serie vuelve a descargar el Capítulo que falló", async ({ page }) => {
  const images = await startImageFixture();
  try {
    const { chapters } = await serieConCapitulos(images, 2, [2]);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await page.goto(SERIE);
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    await page.getByRole("checkbox", { name: /Capítulo 2$/ }).check({ force: true });
    await page.getByTestId("descarga-barra").getByRole("button", { name: "Descargar (1)" }).click();
    await expect(page.getByTestId("capitulo-estado-capitulo-2")).toContainText("Error", {
      timeout: 20_000,
    });

    // La Fuente se recupera: las Páginas del Capítulo 2 vuelven a responder.
    for (const position of [0, 1]) {
      await prisma.page.updateMany({
        where: { chapterId: chapters[1].id, position },
        data: { sourceUrl: images.url(`/academia/capitulo-2/${position}.png`) },
      });
    }
    await page.getByRole("button", { name: "Reintentar Capítulo 2" }).click();
    await expect(page.getByTestId("capitulo-estado-capitulo-2")).toContainText("Descargado", {
      timeout: 20_000,
    });
  } finally {
    await images.close();
  }
});

test("Reintentar en Descargas vuelve a descargar el Capítulo que falló", async ({ page }) => {
  const images = await startImageFixture();
  try {
    const { chapters } = await serieConCapitulos(images, 2, [2]);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await page.goto(SERIE);
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    await page.getByRole("checkbox", { name: /Capítulo 2$/ }).check({ force: true });
    await page.getByTestId("descarga-barra").getByRole("button", { name: "Descargar (1)" }).click();
    await expect(page.getByTestId("capitulo-estado-capitulo-2")).toContainText("Error", {
      timeout: 20_000,
    });

    // La Fuente se recupera: las Páginas del Capítulo 2 vuelven a responder.
    for (const position of [0, 1]) {
      await prisma.page.updateMany({
        where: { chapterId: chapters[1].id, position },
        data: { sourceUrl: images.url(`/academia/capitulo-2/${position}.png`) },
      });
    }
    await abrirDescargas(page);
    const fila = page.getByTestId("descarga-capitulo-2");
    await expect(fila).toContainText("Error");
    await fila.getByRole("button", { name: /^Reintentar la Descarga/ }).click();
    await expect(fila).not.toContainText(/Pendiente|Descargando|Error/, { timeout: 20_000 });
    await expect(fila.getByRole("button", { name: /^Reintentar/ })).toHaveCount(0);
  } finally {
    await images.close();
  }
});

test("Cancelar a mitad de la cola detiene lo pendiente y conserva lo ya descargado", async ({
  page,
}) => {
  const images = await startImageFixture();
  try {
    // El 1 es rápido; el 2 y el 3 tardan: Cancelar cae con el 2 en curso.
    await serieConCapitulos(images, 3, [], [2, 3]);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await page.goto(SERIE);
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    await page.getByRole("button", { name: "Todos", exact: true }).click();
    const barra = page.getByTestId("descarga-barra");
    await barra.getByRole("button", { name: "Descargar (3)" }).click();
    await expect(page.getByTestId("capitulo-estado-capitulo-1")).toContainText("Descargado", {
      timeout: 20_000,
    });

    await barra.getByRole("button", { name: "Cancelar" }).click();
    // Lo ya descargado se conserva y el Capítulo en curso termina.
    await expect(page.getByTestId("capitulo-estado-capitulo-2")).toContainText("Descargado", {
      timeout: 20_000,
    });
    await expect(page.getByTestId("capitulo-estado-capitulo-1")).toContainText("Descargado");
    // El 3 tardaría 1,5 s: pasado ese tiempo no debe haber empezado.
    await page.waitForTimeout(2500);
    await expect(page.getByTestId("capitulo-estado-capitulo-3")).toHaveCount(0);
  } finally {
    await images.close();
  }
});

test("el atajo Todos marca todos los Capítulos de la Serie", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 4);
    await entrar(page);
    await page.goto(SERIE);
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    const barra = page.getByTestId("descarga-barra");
    await expect(barra.getByRole("button", { name: "Descargar (0)" })).toBeDisabled();

    await page.getByRole("button", { name: "Todos", exact: true }).click();
    await expect(barra.getByRole("button", { name: "Descargar (4)" })).toBeEnabled();
    for (const n of [1, 2, 3, 4]) {
      await expect(page.getByRole("checkbox", { name: new RegExp(`Capítulo ${n}$`) })).toBeChecked();
    }
  } finally {
    await images.close();
  }
});

test("el atajo Los que no he leído marca solo los pendientes de leer", async ({ page }) => {
  const images = await startImageFixture();
  try {
    const { chapters } = await serieConCapitulos(images, 4);
    await entrar(page);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: "ana@example.com" } });
    // Capítulos 1 y 3 Leídos: quedan pendientes el 2 y el 4.
    for (const index of [0, 2]) {
      await prisma.chapterRead.create({ data: { userId: user.id, chapterId: chapters[index].id } });
    }
    await page.goto(SERIE);
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    const barra = page.getByTestId("descarga-barra");

    await page.getByRole("button", { name: "Los que no he leído", exact: true }).click();
    await expect(barra.getByRole("button", { name: "Descargar (2)" })).toBeEnabled();
    await expect(page.getByRole("checkbox", { name: /Capítulo 2$/ })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: /Capítulo 4$/ })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: /Capítulo 1$/ })).not.toBeChecked();
    await expect(page.getByRole("checkbox", { name: /Capítulo 3$/ })).not.toBeChecked();
  } finally {
    await images.close();
  }
});

test("el atajo Del Capítulo donde voy en adelante marca desde el Progreso hasta el final", async ({ page }) => {
  const images = await startImageFixture();
  try {
    const { serie, chapters } = await serieConCapitulos(images, 5);
    await entrar(page);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: "ana@example.com" } });
    // El Usuario va por el Capítulo 3.
    await prisma.progress.create({
      data: { userId: user.id, seriesId: serie.id, chapterId: chapters[2].id, page: 1 },
    });
    await page.goto(SERIE);
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    const barra = page.getByTestId("descarga-barra");

    await page.getByRole("button", { name: "Del Capítulo donde voy en adelante", exact: true }).click();
    await expect(barra.getByRole("button", { name: "Descargar (3)" })).toBeEnabled();
    for (const n of [3, 4, 5]) {
      await expect(page.getByRole("checkbox", { name: new RegExp(`Capítulo ${n}$`) })).toBeChecked();
    }
    for (const n of [1, 2]) {
      await expect(page.getByRole("checkbox", { name: new RegExp(`Capítulo ${n}$`) })).not.toBeChecked();
    }
  } finally {
    await images.close();
  }
});

test("el atajo Rango marca de un Capítulo a otro con la lista invertida", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 6);
    await entrar(page);
    // Orden Antiguos: la lista va 1..6, así que el Rango se prueba también al revés (Recientes).
    for (const url of [SERIE, `${SERIE}?orden=antiguos`]) {
      await page.goto(url);
      await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
      const barra = page.getByTestId("descarga-barra");
      await page.getByRole("button", { name: "Rango", exact: true }).click();
      // Se toca primero el final y luego el inicio: el Rango sigue el número, no la posición.
      await page.getByRole("checkbox", { name: /Capítulo 5$/ }).check({ force: true });
      await page.getByRole("checkbox", { name: /Capítulo 2$/ }).check({ force: true });
      await expect(barra.getByRole("button", { name: "Descargar (4)" })).toBeEnabled();
      for (const n of [2, 3, 4, 5]) {
        await expect(page.getByRole("checkbox", { name: new RegExp(`Capítulo ${n}$`) })).toBeChecked();
      }
      for (const n of [1, 6]) {
        await expect(page.getByRole("checkbox", { name: new RegExp(`Capítulo ${n}$`) })).not.toBeChecked();
      }
      await barra.getByRole("button", { name: "Cancelar" }).click();
    }
  } finally {
    await images.close();
  }
});

test("la pulsación larga en un Capítulo entra al modo con ese Capítulo marcado", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 3);
    await entrar(page);
    await page.goto(SERIE);
    await expect(page.getByTestId("descarga-barra")).toHaveCount(0);

    // Pulsación táctil sostenida sobre el Capítulo 2 (el móvil es el caso de uso).
    const enlace = page.getByTestId("capitulo-capitulo-2");
    await enlace.dispatchEvent("pointerdown", { pointerType: "touch", isPrimary: true });
    await page.waitForTimeout(800);
    await enlace.dispatchEvent("pointerup", { pointerType: "touch", isPrimary: true });

    const barra = page.getByTestId("descarga-barra");
    await expect(barra.getByRole("button", { name: "Descargar (1)" })).toBeEnabled();
    await expect(page.getByRole("checkbox", { name: /Capítulo 2$/ })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: /Capítulo 1$/ })).not.toBeChecked();
    // Soltar no abre el Capítulo: seguimos en la Serie.
    await expect(page).toHaveURL(new RegExp(`${SERIE}$`));
  } finally {
    await images.close();
  }
});

// Aviso de espacio antes de descargar (#57, padre #50): estima el peso con el máximo conocido
// por Capítulo (7,8 MiB) y lo compara con el espacio libre (cuota menos uso).
test("avisa si la selección no cabe en el espacio libre del dispositivo", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 3);
    await entrar(page);
    // Poco espacio: 20 MiB libres frente a 3 Capítulos de hasta 7,8 MiB (23,4 MiB).
    await page.addInitScript(() => {
      StorageManager.prototype.estimate = () =>
        Promise.resolve({ quota: 20 * 1024 * 1024, usage: 0 });
    });
    await page.goto(SERIE);
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    await page.getByRole("button", { name: "Todos", exact: true }).click();
    await expect(page.getByTestId("descarga-aviso-espacio")).toBeVisible();
  } finally {
    await images.close();
  }
});

test("avisar por espacio nunca bloquea la descarga", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 3);
    await entrar(page);
    // Poco espacio: 20 MiB libres frente a 3 Capítulos de hasta 7,8 MiB (23,4 MiB).
    await page.addInitScript(() => {
      StorageManager.prototype.estimate = () =>
        Promise.resolve({ quota: 20 * 1024 * 1024, usage: 0 });
    });
    await page.goto(SERIE);
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    await page.getByRole("button", { name: "Todos", exact: true }).click();
    const barra = page.getByTestId("descarga-barra");
    await expect(page.getByTestId("descarga-aviso-espacio")).toBeVisible();
    // El aviso no bloquea: Descargar sigue habilitado y la descarga termina.
    await expect(barra.getByRole("button", { name: "Descargar (3)" })).toBeEnabled();
    await barra.getByRole("button", { name: "Descargar (3)" }).click();
    await expect(page.getByTestId("capitulo-estado-capitulo-1")).toContainText("Descargado", {
      timeout: 20_000,
    });
  } finally {
    await images.close();
  }
});

test("sin dato de espacio libre no avisa", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 3);
    await entrar(page);
    // El dispositivo no reporta espacio: estimate() no existe.
    await page.addInitScript(() => {
      Object.defineProperty(StorageManager.prototype, "estimate", { value: undefined });
    });
    await page.goto(SERIE);
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    await page.getByRole("button", { name: "Todos", exact: true }).click();
    const barra = page.getByTestId("descarga-barra");
    await expect(barra.getByRole("button", { name: "Descargar (3)" })).toBeEnabled();
    await expect(page.getByTestId("descarga-aviso-espacio")).toHaveCount(0);
  } finally {
    await images.close();
  }
});

test("un Capítulo cuyo manifiesto falla queda en Error y se puede Reintentar en la Serie (#55)", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 2);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await page.goto(SERIE);
    // Falla la petición de la lista de Páginas, antes de bajar ninguna imagen.
    const manifiesto = "**/chapters/capitulo-2/pages";
    await page.context().route(manifiesto, (route) => route.fulfill({ status: 500 }));
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    await page.getByRole("checkbox", { name: /Capítulo 2$/ }).check({ force: true });
    await page.getByTestId("descarga-barra").getByRole("button", { name: "Descargar (1)" }).click();
    await expect(page.getByTestId("capitulo-estado-capitulo-2")).toContainText("Error", {
      timeout: 20_000,
    });

    await page.context().unroute(manifiesto);
    await page.getByRole("button", { name: "Reintentar Capítulo 2" }).click();
    await expect(page.getByTestId("capitulo-estado-capitulo-2")).toContainText("Descargado", {
      timeout: 20_000,
    });
  } finally {
    await images.close();
  }
});

test("Cancelar mientras se pide la lista de Páginas no descarga ese Capítulo (#55)", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 1);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await page.goto(SERIE);
    let soltar = () => {};
    const retenida = new Promise<void>((resolve) => (soltar = resolve));
    let llego = () => {};
    const pedida = new Promise<void>((resolve) => (llego = resolve));
    await page.context().route("**/chapters/capitulo-1/pages", async (route) => {
      llego();
      await retenida;
      await route.continue();
    });
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    await page.getByRole("button", { name: "Todos", exact: true }).click();
    const barra = page.getByTestId("descarga-barra");
    await barra.getByRole("button", { name: "Descargar (1)" }).click();
    await pedida;
    await barra.getByRole("button", { name: "Cancelar" }).click();
    soltar();
    await page.waitForTimeout(2500);
    await expect(page.getByTestId("capitulo-estado-capitulo-1")).toHaveCount(0);
  } finally {
    await images.close();
  }
});

test("la cola retomada al recargar avisa de cuántos Capítulos fallaron (#55)", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 1);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await page.goto(SERIE);
    const manifiesto = "**/chapters/capitulo-1/pages";
    // La petición queda sin responder: la cola sigue guardada al recargar.
    let llego = () => {};
    const pedida = new Promise<void>((resolve) => (llego = resolve));
    await page.context().route(manifiesto, () => llego());
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    await page.getByRole("button", { name: "Todos", exact: true }).click();
    await page.getByTestId("descarga-barra").getByRole("button", { name: "Descargar (1)" }).click();
    await pedida;
    await page.context().unroute(manifiesto);
    await page.context().route(manifiesto, (route) => route.fulfill({ status: 404 }));
    await page.reload();
    await expect(page.getByText("1 Capítulo no se pudo descargar")).toBeVisible({ timeout: 20_000 });
    // Y queda en Error, con Reintentar, en Descargas.
    await abrirDescargas(page);
    await expect(page.getByTestId("descarga-capitulo-1")).toContainText("Error");
  } finally {
    await images.close();
  }
});

test("la barra de selección no tapa el pie (#94)", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 3);
    await entrar(page);
    await page.goto(SERIE);
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    await expect(page.getByTestId("descarga-barra")).toBeVisible();
    // Al final del scroll, que es donde el Usuario busca el pie.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.getByRole("contentinfo").getByRole("link", { name: "Contacto" }).click({ timeout: 5000 });
    await expect(page).toHaveURL("/contacto");
  } finally {
    await images.close();
  }
});
