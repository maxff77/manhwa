import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { lastEmailTo, linkFrom, signUp } from "./support/auth";
import { startImageFixture, type ImageFixture } from "./support/images";
import { seedSeries } from "./support/seed";
import { abrirDescargas, descargarCapitulo } from "./support/descargar";

// Precarga automática (#35, offline-pwa.md). Como downloads.spec.ts: la app
// corriendo sobre el build, con el service worker permitido.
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
  await Promise.all(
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
  return { serie, chapter };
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

/** Lo que el navegador dice de la red: solo Chrome en Android expone `type`. */
async function simularRed(
  page: import("@playwright/test").Page,
  connection: { type?: string; effectiveType?: string } | undefined,
) {
  await page.addInitScript((value) => {
    Object.defineProperty(navigator, "connection", { value, configurable: true });
  }, connection);
}

for (const [caso, connection] of [
  ["sin navigator.connection (iPhone, Firefox)", undefined],
  ["sin tipo de red (escritorio)", { effectiveType: "4g" }],
] as const) {
  test(`la Precarga automática no se ofrece ${caso}`, async ({ page }) => {
    const images = await startImageFixture();
    try {
      await serieConCapitulo(images);
      await entrar(page);
      // Encendida de antes: tampoco así se muestra algo que nunca se ejecuta.
      await page.addInitScript(() => localStorage.setItem("manhwa-preload", "1"));
      await simularRed(page, connection);
      await page.goto("/");
      await waitForServiceWorker(page);
      await descargarCapitulo(page, "academia-de-la-ascension", "capitulo-1", 1);

      await page.goto("/descargas");
      await expect(page.getByTestId("descargas-uso")).toBeVisible();
      await expect(page.getByRole("switch", { name: "Precarga automática" })).toHaveCount(0);
      await expect(page.getByTestId("descargas-tope")).toHaveCount(0);
    } finally {
      await images.close();
    }
  });
}

test("la Precarga automática está apagada y solo se ofrece tras la primera Descarga manual", async ({
  page,
}) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulo(images);
    await entrar(page);
    // Compatible, aunque ahora mismo no haya Wi-Fi.
    await simularRed(page, { type: "cellular" });
    await page.goto("/");
    await waitForServiceWorker(page);

    // Sin ninguna Descarga todavía no se ofrece.
    await page.goto("/descargas");
    await expect(page.getByText("No has descargado ningún Capítulo")).toBeVisible();
    await expect(page.getByRole("switch", { name: "Precarga automática" })).toHaveCount(0);

    await descargarCapitulo(page, "academia-de-la-ascension", "capitulo-1", 1);

    // Tras la primera Descarga manual aparece, apagada por defecto.
    await page.goto("/descargas");
    const ajuste = page.getByRole("switch", { name: "Precarga automática" });
    await expect(ajuste).toBeVisible();
    await expect(ajuste).not.toBeChecked();
  } finally {
    await images.close();
  }
});

test("en un dispositivo compatible se enciende la Precarga, se fija el tope y ambos se recuerdan", async ({
  page,
}) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulo(images);
    await entrar(page);
    await simularRed(page, { type: "wifi" });
    await page.goto("/");
    await waitForServiceWorker(page);
    await descargarCapitulo(page, "academia-de-la-ascension", "capitulo-1", 1);

    await page.goto("/descargas");
    const ajuste = page.getByRole("switch", { name: "Precarga automática" });
    await expect(ajuste).toBeVisible();
    // El Usuario pulsa el interruptor (la pista), no la etiqueta.
    await page.locator("#descargas .switch__control").click();
    await expect(ajuste).toBeChecked();
    await expect(page.getByText(/Las que descargas tú no se tocan/)).toBeVisible();

    const tope = page.getByTestId("descargas-tope");
    await tope.getByRole("button").click();
    await page.getByRole("option", { name: "2 GB" }).click();
    await expect(tope).toContainText("2 GB");

    await page.reload();
    await expect(ajuste).toBeChecked();
    await expect(tope).toContainText("2 GB");
  } finally {
    await images.close();
  }
});

test("con la Precarga encendida y Wi-Fi se descarga el próximo Capítulo no leído de la Serie reciente", async ({
  page,
}) => {
  const images = await startImageFixture();
  try {
    const { serie, chapter } = await serieConCapitulo(images);
    const source = await prisma.source.findFirstOrThrow({ where: { slug: "fake" } });
    const next = await prisma.chapter.create({
      data: {
        seriesId: serie.id,
        sourceId: source.id,
        externalId: "capitulo-2",
        number: 2,
        publishedAt: new Date("2026-01-02T12:00:00.000Z"),
      },
    });
    const nextPages = await Promise.all(
      Array.from({ length: 3 }, (_, position) =>
        prisma.page.create({
          data: {
            chapterId: next.id,
            position,
            sourceUrl: images.url(`/academia/capitulo-2/${position}.png`),
          },
        }),
      ),
    );
    await entrar(page);
    // La Serie es «reciente»: el Usuario tiene Progreso en el Capítulo 1.
    const user = await prisma.user.findFirstOrThrow({ where: { email: "ana@example.com" } });
    await prisma.progress.create({
      data: { userId: user.id, seriesId: serie.id, chapterId: chapter.id, page: 2 },
    });
    // Ajuste encendido y un navegador que expone el tipo de red: Wi-Fi.
    await page.addInitScript(() => {
      localStorage.setItem("manhwa-preload", "1");
      Object.defineProperty(navigator, "connection", { value: { type: "wifi" }, configurable: true });
    });
    await page.goto("/");

    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const cache = await caches.open("offline-pages");
            return (await cache.keys()).map((r) => new URL(r.url).pathname).sort();
          }),
        { timeout: 20_000 },
      )
      .toEqual(nextPages.map((p) => `/api/offline/pages/${p.id}`).sort());

    // Queda registrada como automática, no como manual.
    await abrirDescargas(page);
    const fila = page.getByTestId("descarga-capitulo-2");
    await expect(fila).toContainText("Automática");
    await expect(fila).not.toContainText(/Pendiente|Descargando|Error/);
  } finally {
    await images.close();
  }
});

/** Serie con el Capítulo 1 (el del Progreso) y un Capítulo 2 de 3 Páginas por precargar. */
async function serieConSiguiente(images: ImageFixture, slug: string, title: string) {
  const serie = await seedSeries({ slug, title, titleNormalized: title.toLowerCase() });
  const source =
    (await prisma.source.findFirst({ where: { slug: "fake" } })) ??
    (await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } }));
  await prisma.seriesSource.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: slug },
  });
  const primero = await prisma.chapter.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: `${slug}-1`, number: 1 },
  });
  const siguiente = await prisma.chapter.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: `${slug}-2`, number: 2 },
  });
  const pages = await Promise.all(
    Array.from({ length: 3 }, (_, position) =>
      prisma.page.create({
        data: {
          chapterId: siguiente.id,
          position,
          sourceUrl: images.url(`/${slug}/2/${position}.png`),
        },
      }),
    ),
  );
  return { serie, primero, pages };
}

test("si el almacenamiento está lleno la Descarga se rechaza con un mensaje claro y acceso a Descargas", async ({
  page,
}) => {
  const images = await startImageFixture();
  try {
    await serieConCapitulo(images);
    await entrar(page);
    // El navegador rechaza escribir en Cache Storage: cuota llena.
    await page.addInitScript(() => {
      Cache.prototype.put = () =>
        Promise.reject(new DOMException("Quota exceeded", "QuotaExceededError"));
    });
    await page.goto("/series/academia-de-la-ascension");
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    // La barra fija puede tapar la casilla al borde de la ventana: se centra antes de pulsar.
    const casilla = page.getByRole("checkbox", { name: /Capítulo 1$/ });
    await casilla.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await casilla.check({ force: true });
    await page.getByTestId("descarga-barra").getByRole("button", { name: "Descargar (1)" }).click();

    const aviso = page.getByText("No hay espacio en este dispositivo");
    await expect(aviso).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Descargas" })).toBeVisible();
  } finally {
    await images.close();
  }
});

test.describe("iOS sin instalar en la pantalla de inicio", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  });

  test("Descargas muestra un aviso persistente con instrucciones de instalación", async ({
    page,
  }) => {
    await entrar(page);
    await page.goto("/descargas");
    // Persistente: está aunque no haya ninguna Descarga todavía.
    await expect(page.getByText("No has descargado ningún Capítulo")).toBeVisible();
    const aviso = page.getByTestId("descargas-ios");
    await expect(aviso).toBeVisible();
    await expect(aviso).toContainText("pantalla de inicio");
  });
});

test("al pasar el tope se evicta la automática más antigua y la nueva se guarda", async ({
  page,
}) => {
  const images = await startImageFixture();
  try {
    const dos = await serieConSiguiente(images, "dos", "Serie Dos");
    const uno = await serieConSiguiente(images, "uno", "Serie Uno");
    await entrar(page);
    const user = await prisma.user.findFirstOrThrow({ where: { email: "ana@example.com" } });
    // «Uno» es la más reciente: se precarga primero (3 Páginas × 70 B = 210 B).
    await prisma.progress.create({
      data: { userId: user.id, seriesId: dos.serie.id, chapterId: dos.primero.id, page: 1 },
    });
    await prisma.progress.create({
      data: { userId: user.id, seriesId: uno.serie.id, chapterId: uno.primero.id, page: 1 },
    });
    // Tope de 300 B: cabe un Capítulo automático, no dos.
    await page.addInitScript(() => {
      localStorage.setItem("manhwa-preload", "1");
      localStorage.setItem("manhwa-preload-cap", "300");
      Object.defineProperty(navigator, "connection", { value: { type: "wifi" }, configurable: true });
    });
    await page.goto("/");

    // Gana la segunda en precargarse; la primera, más antigua, se evicta.
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const cache = await caches.open("offline-pages");
            return (await cache.keys()).map((r) => new URL(r.url).pathname).sort();
          }),
        { timeout: 20_000 },
      )
      .toEqual(dos.pages.map((p) => `/api/offline/pages/${p.id}`).sort());

    await abrirDescargas(page);
    await expect(page.getByTestId("descarga-dos-2")).toContainText("Automática");
    await expect(page.getByTestId("descarga-uno-2")).toHaveCount(0);
  } finally {
    await images.close();
  }
});
