import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { lastEmailTo, linkFrom, signUp } from "./support/auth";
import { startImageFixture, type ImageFixture } from "./support/images";
import { seedSeries } from "./support/seed";
import { abrirDescargas } from "./support/descargar";

// Cola de descarga persistente (#56, padre #50). Mismo seam que
// series-download.spec.ts: la app corriendo sobre el build, con el service
// worker permitido y la sesión viviendo en la pestaña.
test.use({ serviceWorkers: "allow", viewport: { width: 1280, height: 900 } });

const PASSWORD = "contrasena-larga-123";
const SERIE = "/series/academia-de-la-ascension";

/** Serie con `count` Capítulos de 2 Páginas; los de `lentos` tardan 1,5 s por Página. */
async function serieConCapitulos(images: ImageFixture, count: number, lentos: number[] = []) {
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
              `/${lentos.includes(n) ? "lento" : "academia"}/capitulo-${n}/${position}.png`,
            ),
          },
        }),
      ),
    );
  }
  return serie;
}

/** La sesión vive en la pestaña (ver downloads.spec.ts). */
async function entrar(page: import("@playwright/test").Page) {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  expect((await signUp(page.request, input)).status()).toBe(200);
  const url = linkFrom(await lastEmailTo(page.request, input.email));
  expect((await page.goto(url))?.status()).toBe(200);
}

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

/** Capítulos con estado `listo` en el manifiesto local de Descargas (IndexedDB). */
function capitulosListos(page: import("@playwright/test").Page) {
  return page.evaluate(
    async () => {
      // Abrir una base que aún no existe la crea vacía (v1, sin almacén) y la app
      // ya no podría guardar Descargas: se mira antes de abrir.
      const existing = await indexedDB.databases();
      if (!existing.some((d) => d.name === "manhwa-downloads")) return 0;
      return new Promise<number>((resolve) => {
        const open = indexedDB.open("manhwa-downloads");
        open.onerror = () => resolve(0);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains("chapters")) {
            db.close();
            return resolve(0);
          }
          const all = db.transaction("chapters").objectStore("chapters").getAll();
          all.onsuccess = () => {
            db.close();
            resolve((all.result as Array<{ state: string }>).filter((r) => r.state === "listo").length);
          };
          all.onerror = () => {
            db.close();
            resolve(0);
          };
        };
      });
    },
  );
}

/** Registros del manifiesto local de Descargas, en cualquier estado. */
function registros(page: import("@playwright/test").Page) {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open("manhwa-downloads");
        open.onsuccess = () => {
          const db = open.result;
          const count = db.transaction("chapters").objectStore("chapters").count();
          count.onsuccess = () => {
            db.close();
            resolve(count.result);
          };
        };
      }),
  );
}

/** Entradas pendientes en la cola de descarga guardada (IndexedDB local). */
function colaGuardada(page: import("@playwright/test").Page) {
  return page.evaluate(async () => {
    // Abrir una base inexistente la crea vacía: se mira antes de abrir.
    const existing = await indexedDB.databases();
    if (!existing.some((d) => d.name === "manhwa-download-queue")) return 0;
    return new Promise<number>((resolve) => {
      const open = indexedDB.open("manhwa-download-queue");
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
    });
  });
}

test("recargar a mitad de descarga continúa la cola con un aviso visible", async ({ page }) => {
  const images = await startImageFixture();
  try {
    // El 1 es rápido; el 2 y el 3 tardan: la recarga cae con el 2 en curso.
    await serieConCapitulos(images, 3, [2, 3]);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await page.goto(SERIE);
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    await page.getByRole("button", { name: "Todos", exact: true }).click();
    await page.getByTestId("descarga-barra").getByRole("button", { name: "Descargar (3)" }).click();
    await expect(page.getByTestId("capitulo-estado-capitulo-1")).toContainText("Descargado", {
      timeout: 20_000,
    });

    await page.reload();

    // Al reabrir la app la cola sigue sola y lo dice.
    await expect(page.getByText("Retomando la descarga")).toBeVisible({ timeout: 10_000 });
    await expect.poll(() => capitulosListos(page), { timeout: 30_000 }).toBe(3);
  } finally {
    await images.close();
  }
});

/** Pide la descarga de todos los Capítulos de la Serie y espera a que el 1 esté listo. */
async function descargarTodos(page: import("@playwright/test").Page, count: number) {
  await page.goto("/");
  await waitForServiceWorker(page);
  await page.goto(SERIE);
  await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
  await page.getByRole("button", { name: "Todos", exact: true }).click();
  await page.getByTestId("descarga-barra").getByRole("button", { name: `Descargar (${count})` }).click();
  await expect(page.getByTestId("capitulo-estado-capitulo-1")).toContainText("Descargado", {
    timeout: 20_000,
  });
}

test("al salir de la Serie y volver se ven el avance y Cancelar, que deja terminar el Capítulo en curso (#107)", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 4, [2, 3, 4]);
    await entrar(page);
    await descargarTodos(page, 4);

    // Navegación dentro de la app: recargar sería otro caso (la cola se retoma).
    await page.getByRole("banner").getByRole("link", { name: "Catálogo" }).first().click();
    await expect(page).toHaveURL(/\/catalogo/);
    await page.goBack();

    const barra = page.getByTestId("descarga-barra");
    await expect(barra).toContainText(/Descargando \d de 4/);
    await expect(page.getByTestId("capitulo-estado-capitulo-2")).toContainText(/\d\/2/);
    await barra.getByRole("button", { name: "Cancelar" }).click();
    await expect(barra).toHaveCount(0);

    await expect(page.getByTestId("capitulo-estado-capitulo-2")).toContainText("Descargado", {
      timeout: 20_000,
    });
    await expect.poll(() => colaGuardada(page)).toBe(0);
    await page.waitForTimeout(2500);
    expect(await registros(page)).toBe(2);
  } finally {
    await images.close();
  }
});

test("una selección hecha tras Cancelar no se borra cuando termina el Capítulo en curso (#107)", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 3, [2, 3]);
    await entrar(page);
    await descargarTodos(page, 3);

    const barra = page.getByTestId("descarga-barra");
    await expect(page.getByTestId("capitulo-estado-capitulo-2")).toContainText(/\d\/2/);
    await barra.getByRole("button", { name: "Cancelar" }).click();
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    await page.getByRole("checkbox", { name: /Capítulo 3$/ }).check({ force: true });

    await expect.poll(() => capitulosListos(page), { timeout: 20_000 }).toBe(2);
    await page.waitForTimeout(500);
    await expect(barra.getByRole("button", { name: "Descargar (1)" })).toBeEnabled();
  } finally {
    await images.close();
  }
});

test("la lista de Descargas avanza en vivo sin recargar (#107)", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 3, [2, 3]);
    await entrar(page);
    await descargarTodos(page, 3);

    await abrirDescargas(page);
    // La recarga retoma la cola; a partir de aquí no se vuelve a navegar.
    await expect(page.getByTestId("descarga-capitulo-2")).toContainText("Descargando");
    await expect(page.getByTestId("descarga-capitulo-2")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("descarga-capitulo-2")).not.toContainText(/Pendiente|Descargando|Error/, { timeout: 20_000 });
    await expect(page.getByTestId("descarga-capitulo-3")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("descarga-capitulo-3")).not.toContainText(/Pendiente|Descargando|Error/, { timeout: 20_000 });
    await expect(page.getByTestId("descargas-uso")).toContainText("3 Capítulos");
  } finally {
    await images.close();
  }
});

test("la cola retomada al recargar se ve en la Serie y se puede Cancelar (#107)", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 4, [2, 3, 4]);
    await entrar(page);
    await descargarTodos(page, 4);

    await page.reload();

    const barra = page.getByTestId("descarga-barra");
    await expect(barra).toContainText(/Descargando \d de 3/);
    await barra.getByRole("button", { name: "Cancelar" }).click();
    await expect(barra).toHaveCount(0);
    await expect.poll(() => colaGuardada(page), { timeout: 10_000 }).toBe(0);
    await page.waitForTimeout(2500);
    expect(await registros(page)).toBe(2);
  } finally {
    await images.close();
  }
});

test("con cola manual pendiente la Precarga automática no descarga nada", async ({ page }) => {
  const images = await startImageFixture();
  try {
    // El 3 (manual) tarda; el 2 es lo que precargaría la app tras el Progreso en el 1.
    const serie = await serieConCapitulos(images, 3, [3]);
    await entrar(page);
    const chapters = await prisma.chapter.findMany({
      where: { seriesId: serie.id },
      orderBy: { number: "asc" },
    });
    const user = await prisma.user.findFirstOrThrow({ where: { email: "ana@example.com" } });
    await prisma.progress.create({
      data: { userId: user.id, seriesId: serie.id, chapterId: chapters[0].id, page: 1 },
    });
    await page.goto("/");
    await waitForServiceWorker(page);

    // Cola manual guardada en el dispositivo: el Capítulo 3 quedó pendiente.
    await page.evaluate(async (row) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open("manhwa-download-queue", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("queue", { keyPath: "chapterId" });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("queue", "readwrite");
        tx.objectStore("queue").put(row);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    }, {
      chapterId: chapters[2].id,
      slug: "academia-de-la-ascension",
      externalId: "capitulo-3",
      order: Date.now(),
    });

    // Precarga encendida y Wi-Fi: sin cola pendiente bajaría el Capítulo 2.
    await page.addInitScript(() => {
      localStorage.setItem("manhwa-preload", "1");
      Object.defineProperty(navigator, "connection", { value: { type: "wifi" }, configurable: true });
    });
    await page.goto("/");

    await expect(page.getByText("Retomando la descarga")).toBeVisible({ timeout: 10_000 });
    await expect.poll(() => capitulosListos(page), { timeout: 30_000 }).toBe(1);
    // Terminada la cola manual, el Capítulo 2 tampoco se precargó.
    await page.waitForTimeout(2000);
    expect(await capitulosListos(page)).toBe(1);
  } finally {
    await images.close();
  }
});

test("Cancelar y un Capítulo con Error salen de la cola guardada y no reaparecen al recargar", async ({ page }) => {
  const images = await startImageFixture();
  try {
    // El 1 es rápido; el 2 y el 3 tardan: Cancelar cae con el 2 en curso.
    await serieConCapitulos(images, 3, [2, 3]);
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
    // El Capítulo en curso termina; el 3 no llegó a empezar.
    await expect(page.getByTestId("capitulo-estado-capitulo-2")).toContainText("Descargado", {
      timeout: 20_000,
    });
    await expect.poll(() => colaGuardada(page), { timeout: 10_000 }).toBe(0);

    // Al recargar no reaparece nada: ni aviso ni el Capítulo 3 descargándose.
    await page.reload();
    await page.waitForTimeout(2500);
    await expect(page.getByText("Retomando la descarga")).toHaveCount(0);
    await expect(page.getByTestId("capitulo-estado-capitulo-3")).toHaveCount(0);
  } finally {
    await images.close();
  }
});

test("cerrar sesión purga también la cola de descarga guardada", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 3, [2, 3]);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await page.goto(SERIE);
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    await page.getByRole("button", { name: "Todos", exact: true }).click();
    await page.getByTestId("descarga-barra").getByRole("button", { name: "Descargar (3)" }).click();
    await expect(page.getByTestId("capitulo-estado-capitulo-1")).toContainText("Descargado", {
      timeout: 20_000,
    });
    // A mitad de la cola: quedan el 2 y el 3 guardados.
    await expect.poll(() => colaGuardada(page)).toBeGreaterThan(0);

    await page.goto("/ajustes");
    await page.getByRole("button", { name: "Cerrar sesión", exact: true }).click();
    await expect(page).toHaveURL("/");
    expect(await colaGuardada(page)).toBe(0);
  } finally {
    await images.close();
  }
});

test("borrar la cuenta purga las Descargas y la cola de descarga guardada", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulos(images, 3, [2, 3]);
    await entrar(page);
    await page.goto("/");
    await waitForServiceWorker(page);
    await page.goto(SERIE);
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    await page.getByRole("button", { name: "Todos", exact: true }).click();
    await page.getByTestId("descarga-barra").getByRole("button", { name: "Descargar (3)" }).click();
    await expect(page.getByTestId("capitulo-estado-capitulo-1")).toContainText("Descargado", {
      timeout: 20_000,
    });
    await expect.poll(() => colaGuardada(page)).toBeGreaterThan(0);

    await page.goto("/ajustes");
    await page.getByRole("button", { name: "Borrar mi cuenta" }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByLabel("Confirma tu email").fill("ana@example.com");
    await dialog.getByLabel("Confirma tu contraseña", { exact: true }).fill(PASSWORD);
    await dialog.getByRole("button", { name: "Borrar definitivamente" }).click();
    await expect(page).toHaveURL("/");
    expect(await colaGuardada(page)).toBe(0);
    // Lo que ya estaba bajando no puede volver a escribir tras la purga.
    await page.waitForTimeout(6_000);
    expect(await registros(page)).toBe(0);
  } finally {
    await images.close();
  }
});

test.describe("con una Página que no responde", () => {
  // Sin service worker: page.route ve las peticiones de la Descarga y las deja colgadas.
  test.use({ serviceWorkers: "block" });

  test("cerrar sesión no se queda esperando a la Descarga en curso", async ({ page }) => {
    const images = await startImageFixture();
    try {
      await serieConCapitulos(images, 1);
      await entrar(page);
      await page.route("**/api/offline/pages/**", () => {});
      await page.goto(SERIE);
      await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
      await page.getByRole("button", { name: "Todos", exact: true }).click();
      await page.getByTestId("descarga-barra").getByRole("button", { name: "Descargar (1)" }).click();
      await expect.poll(() => colaGuardada(page)).toBe(1);

      // Al cargar Ajustes la cola se retoma sola y vuelve a quedarse colgada.
      const colgada = page.waitForRequest("**/api/offline/pages/**");
      await page.goto("/ajustes");
      await colgada;
      await page.getByRole("button", { name: "Cerrar sesión", exact: true }).click();
      await expect(page).toHaveURL("/");
    } finally {
      await images.close();
    }
  });
});
