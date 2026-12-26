import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { lastEmailTo, linkFrom, signIn, signUp, skipTastes, verifiedUser } from "./support/auth";
import { seedSeries } from "./support/seed";
import { startImageFixture, type ImageFixture } from "./support/images";

const PASSWORD = "contrasena-larga-123";

/**
 * Serie con vínculo a la Fuente falsa y tres Capítulos; el 2 tiene Páginas.
 * El adapter falso arranca vacío en el arnés: abrir el Capítulo sirve lo
 * persistido (v1.md).
 */
async function serieConCapitulos() {
  const serie = await seedSeries();
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.seriesSource.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" },
  });
  const chapters: Array<{ id: string }> = [];
  for (const n of [1, 2, 3]) {
    chapters.push(
      await prisma.chapter.create({
        data: {
          seriesId: serie.id,
          sourceId: source.id,
          externalId: `capitulo-${n}`,
          number: n,
          publishedAt: new Date(`2026-01-0${n}T12:00:00.000Z`),
        },
      }),
    );
  }
  await prisma.page.createMany({
    data: [0, 1, 2].map((position) => ({
      chapterId: chapters[1].id,
      position,
      sourceUrl: `https://media.example/academia/capitulo-2/${position}.webp`,
    })),
  });
  return { serie, chapters };
}

async function lectora(request: Parameters<typeof verifiedUser>[0]) {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  await verifiedUser(request, input);
  return prisma.user.findUniqueOrThrow({ where: { email: input.email } });
}

test("PUT progress guarda el Progreso del Usuario y responde 204", async ({ request }) => {
  const user = await lectora(request);
  const { serie, chapters } = await serieConCapitulos();

  const response = await request.put(`/api/series/${serie.slug}/progress`, {
    data: { chapterId: chapters[1].id, page: 2 },
  });
  expect(response.status()).toBe(204);

  const saved = await prisma.progress.findUnique({
    where: { userId_seriesId: { userId: user.id, seriesId: serie.id } },
  });
  expect(saved).toMatchObject({ chapterId: chapters[1].id, page: 2 });
});

test("PUT progress con un Capítulo de otra Serie devuelve 400 y no guarda nada", async ({ request }) => {
  const user = await lectora(request);
  const { serie } = await serieConCapitulos();
  const otra = await seedSeries({ slug: "otra-serie", title: "Otra Serie", titleNormalized: "otra serie" });
  const source = await prisma.source.findUniqueOrThrow({ where: { slug: "fake" } });
  const ajeno = await prisma.chapter.create({
    data: { seriesId: otra.id, sourceId: source.id, externalId: "capitulo-9", number: 9 },
  });

  const response = await request.put(`/api/series/${serie.slug}/progress`, {
    data: { chapterId: ajeno.id, page: 1 },
  });
  expect(response.status()).toBe(400);
  expect((await response.json()).error).toBeTruthy();
  expect(await prisma.progress.count({ where: { userId: user.id } })).toBe(0);
});

test("PUT progress dos veces deja una sola fila con la última escritura", async ({ request }) => {
  const user = await lectora(request);
  const { serie, chapters } = await serieConCapitulos();

  expect(
    (
      await request.put(`/api/series/${serie.slug}/progress`, {
        data: { chapterId: chapters[1].id, page: 2 },
      })
    ).status(),
  ).toBe(204);
  expect(
    (
      await request.put(`/api/series/${serie.slug}/progress`, {
        data: { chapterId: chapters[0].id, page: 0 },
      })
    ).status(),
  ).toBe(204);

  expect(await prisma.progress.count({ where: { userId: user.id } })).toBe(1);
  const saved = await prisma.progress.findUniqueOrThrow({
    where: { userId_seriesId: { userId: user.id, seriesId: serie.id } },
  });
  expect(saved).toMatchObject({ chapterId: chapters[0].id, page: 0 });
});

test("GET progress devuelve el Progreso guardado y null sin Progreso; sin sesión 401", async ({ request, browser }) => {
  await lectora(request);
  const { serie, chapters } = await serieConCapitulos();

  // Sin Progreso aún: null, no 404.
  const empty = await request.get(`/api/series/${serie.slug}/progress`);
  expect(empty.status()).toBe(200);
  expect(await empty.json()).toEqual({ progress: null, read: [] });

  expect(
    (
      await request.put(`/api/series/${serie.slug}/progress`, {
        data: { chapterId: chapters[1].id, page: 2 },
      })
    ).status(),
  ).toBe(204);

  const saved = await request.get(`/api/series/${serie.slug}/progress`);
  expect(saved.status()).toBe(200);
  expect(saved.headers()["cache-control"]).toContain("no-store");
  expect(await saved.json()).toEqual({ progress: { externalId: "capitulo-2", page: 2 }, read: [] });

  // Sin sesión: 401 JSON, nunca un redirect.
  const anon = await browser.newContext();
  try {
    const response = await anon.request.get(`/api/series/${serie.slug}/progress`);
    expect(response.status()).toBe(401);
    expect((await response.json()).error).toBeTruthy();
  } finally {
    await anon.close();
  }
});

test("GET progress incluye los Capítulos Leídos de la Serie para el Usuario", async ({ request }) => {
  const user = await lectora(request);
  const { serie, chapters } = await serieConCapitulos();
  const source = await prisma.source.findUniqueOrThrow({ where: { slug: "fake" } });
  const otra = await seedSeries({ slug: "otra-serie", title: "Otra Serie", titleNormalized: "otra serie" });
  const ajeno = await prisma.chapter.create({
    data: { seriesId: otra.id, sourceId: source.id, externalId: "capitulo-9", number: 9 },
  });
  const otro = await prisma.user.create({ data: { id: "otro-usuario", name: "Otro", email: "otro@example.com" } });
  await prisma.chapterRead.createMany({
    data: [
      { userId: user.id, chapterId: chapters[2].id },
      { userId: user.id, chapterId: chapters[0].id },
      // Otra Serie y otro Usuario: no cuentan.
      { userId: user.id, chapterId: ajeno.id },
      { userId: otro.id, chapterId: chapters[1].id },
    ],
  });

  const response = await request.get(`/api/series/${serie.slug}/progress`);
  expect(response.status()).toBe(200);
  // Sin Progreso las marcas viajan igual, en orden de Capítulo.
  expect(await response.json()).toEqual({ progress: null, read: ["capitulo-1", "capitulo-3"] });
});

/**
 * Serie legible en el navegador: tres Capítulos y 30 Páginas del Capítulo 2
 * servidas por el servidor local de fixtures (cero red externa).
 */
async function serieConLector(images: ImageFixture) {
  const { serie, chapters } = await serieConCapitulos();
  await prisma.page.deleteMany({ where: { chapterId: chapters[1].id } });
  await prisma.page.createMany({
    data: Array.from({ length: 30 }, (_, position) => ({
      chapterId: chapters[1].id,
      position,
      sourceUrl: images.url(`/academia/capitulo-2/${position}.png`),
    })),
  });
  return { serie, chapters };
}

/** Registra y verifica; abre el enlace en el navegador para dejarle la sesión. */
async function lectoraEnNavegador(
  page: import("@playwright/test").Page,
  request: import("@playwright/test").APIRequestContext,
) {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  expect((await signUp(request, input)).status()).toBe(200);
  const url = linkFrom(await lastEmailTo(request, input.email));
  await skipTastes(input.email);
  const nav = await page.goto(url);
  expect(nav?.status()).toBe(200);
  return prisma.user.findUniqueOrThrow({ where: { email: input.email } });
}

test("el lector guarda Progreso al cambiar de Página y lo restaura en otro dispositivo", async ({ page, browser }) => {
  const images = await startImageFixture();
  try {
    const user = await lectoraEnNavegador(page, page.request);
    const { serie, chapters } = await serieConLector(images);
    const url = `/series/${serie.slug}/capitulo/capitulo-2`;

    await page.goto(url);
    await expect(page.getByTestId("pagina-0")).toBeAttached();
    await page.getByTestId("pagina-12").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("lector-posicion")).toContainText("13/30");

    // El servidor recibió la Página (escritura throttled al cambiar de Página).
    await expect
      .poll(async () => {
        const row = await prisma.progress.findUnique({
          where: { userId_seriesId: { userId: user.id, seriesId: serie.id } },
        });
        return row ? { chapterId: row.chapterId, page: row.page } : null;
      })
      .toEqual({ chapterId: chapters[1].id, page: 12 });

    // Otro dispositivo: misma cuenta, sin IndexedDB. Retoma la Página del
    // servidor, al inicio de ella.
    const otro = await browser.newContext();
    try {
      const cookies = await page.context().storageState();
      await otro.addCookies(cookies.cookies);
      const otraPagina = await otro.newPage();
      await otraPagina.goto(url);
      await expect(otraPagina.getByTestId("lector-posicion")).toContainText("13/30");
    } finally {
      await otro.close();
    }
  } finally {
    await images.close();
  }
});

/** Anota cada PUT de Progreso que sale del navegador. */
function escriturasDeProgreso(page: import("@playwright/test").Page) {
  const escrituras: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "PUT" && req.url().includes("/progress")) escrituras.push(req.postData() ?? "");
  });
  return escrituras;
}

/**
 * Posición local del lector (IndexedDB) para un Capítulo. Solo la escribe el
 * lector ya restaurado: verla prueba que el lector estaba atento y que lo
 * único que frenó la escritura de Progreso fue el umbral.
 */
function posicionLocal(page: import("@playwright/test").Page, chapterId: string) {
  return page.evaluate(
    (key) =>
      new Promise<{ page: number; off: number } | null>((resolve) => {
        const open = indexedDB.open("manhwa-reader");
        open.onerror = () => resolve(null);
        open.onsuccess = () => {
          const db = open.result;
          // Sin cerrar, la conexión bloquearía la apertura del lector.
          const done = (value: { page: number; off: number } | null) => {
            db.close();
            resolve(value);
          };
          if (!db.objectStoreNames.contains("pos")) return done(null);
          const get = db.transaction("pos").objectStore("pos").get(key);
          get.onsuccess = () => done(get.result ?? null);
          get.onerror = () => done(null);
        };
      }),
    chapterId,
  );
}

test("abrir un Capítulo y salir sin bajar no cambia el Progreso", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await lectoraEnNavegador(page, page.request);
    const { serie, chapters } = await serieConLector(images);
    // El Usuario va por el Capítulo 3; abre el 2 solo para mirarlo.
    expect(
      (
        await page.request.put(`/api/series/${serie.slug}/progress`, {
          data: { chapterId: chapters[2].id, page: 1 },
        })
      ).status(),
    ).toBe(204);
    const escrituras = escriturasDeProgreso(page);

    await page.goto(`/series/${serie.slug}/capitulo/capitulo-2`);
    await expect(page.getByTestId("lector-posicion")).toContainText("1/30");
    // Un roce dentro de la primera Página no es bajar a la siguiente. Se roza
    // hasta que el lector anota un offset en local (ya restauró): la Página 0
    // empieza bajo la barra, así que los primeros píxeles dan offset 0.
    await expect
      .poll(async () => {
        await page.mouse.wheel(0, 40);
        return (await posicionLocal(page, chapters[1].id))?.off ?? 0;
      })
      .toBeGreaterThan(0);
    expect((await posicionLocal(page, chapters[1].id))?.page).toBe(0);
    await expect(page.getByTestId("lector-posicion")).toContainText("1/30");

    await page.getByTestId("lector-volver-serie").click();
    await expect(page).toHaveURL(`/series/${serie.slug}`);

    expect(escrituras).toEqual([]);
    const progreso = await page.request.get(`/api/series/${serie.slug}/progress`);
    expect(await progreso.json()).toEqual({ progress: { externalId: "capitulo-3", page: 1 }, read: [] });
  } finally {
    await images.close();
  }
});

/** Simula ocultar la pestaña (cambiar de app, bloquear el teléfono). */
async function ocultarPestana(page: import("@playwright/test").Page) {
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

test("ocultar la pestaña antes de bajar no escribe Progreso", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await lectoraEnNavegador(page, page.request);
    const { serie, chapters } = await serieConLector(images);
    expect(
      (
        await page.request.put(`/api/series/${serie.slug}/progress`, {
          data: { chapterId: chapters[2].id, page: 1 },
        })
      ).status(),
    ).toBe(204);
    const escrituras = escriturasDeProgreso(page);

    await page.goto(`/series/${serie.slug}/capitulo/capitulo-2`);
    await expect(page.getByTestId("lector-posicion")).toContainText("1/30");
    // Se oculta hasta que el lector anota la posición en local (ya restauró).
    await expect
      .poll(async () => {
        await ocultarPestana(page);
        return (await posicionLocal(page, chapters[1].id))?.page ?? null;
      })
      .toBe(0);

    expect(escrituras).toEqual([]);
    const progreso = await page.request.get(`/api/series/${serie.slug}/progress`);
    expect(await progreso.json()).toEqual({ progress: { externalId: "capitulo-3", page: 1 }, read: [] });
  } finally {
    await images.close();
  }
});

test("el salto de restauración no escribe hasta bajar más allá de la Página restaurada", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await lectoraEnNavegador(page, page.request);
    const { serie, chapters } = await serieConLector(images);
    const url = `/series/${serie.slug}/capitulo/capitulo-2`;
    const progreso = async () =>
      (await (await page.request.get(`/api/series/${serie.slug}/progress`)).json()).progress;

    // Este dispositivo guarda su posición local en la Página 12 del Capítulo 2.
    await page.goto(url);
    await page.getByTestId("pagina-12").scrollIntoViewIfNeeded();
    await expect.poll(progreso).toEqual({ externalId: "capitulo-2", page: 12 });
    // Después el Usuario sigue leyendo en el Capítulo 3.
    expect(
      (
        await page.request.put(`/api/series/${serie.slug}/progress`, {
          data: { chapterId: chapters[2].id, page: 1 },
        })
      ).status(),
    ).toBe(204);
    const escrituras = escriturasDeProgreso(page);

    // Vuelve a abrir el Capítulo 2: salta a la Página 12 guardada en local.
    await page.goto(url);
    await expect(page.getByTestId("lector-posicion")).toContainText("13/30");
    const restaurado = await page.evaluate(() => window.scrollY);
    // Un roce dentro de la Página restaurada no la supera.
    await page.mouse.wheel(0, 100);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(restaurado);
    await expect(page.getByTestId("lector-posicion")).toContainText("13/30");
    expect(escrituras).toEqual([]);
    expect(await progreso()).toEqual({ externalId: "capitulo-3", page: 1 });

    // Bajar más allá de la Página restaurada sí es leer.
    await page.getByTestId("pagina-14").scrollIntoViewIfNeeded();
    await expect.poll(progreso).toEqual({ externalId: "capitulo-2", page: 14 });

    // Ya leyendo, salir antes del throttle (5 s) manda la posición viva. La
    // barra está oculta tras bajar: el clic se despacha sin mover la ventana.
    await page.getByTestId("pagina-16").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("lector-posicion")).toContainText("17/30");
    await page.getByTestId("lector-volver-serie").dispatchEvent("click");
    await expect(page).toHaveURL(`/series/${serie.slug}`);
    await expect.poll(progreso, { timeout: 2_000 }).toEqual({ externalId: "capitulo-2", page: 16 });
  } finally {
    await images.close();
  }
});

test("sin sesión el lector no escribe Progreso ni marca Leído", async ({ page }) => {
  const images = await startImageFixture();
  try {
    const { serie, chapters } = await serieConLector(images);
    const escrituras: string[] = [];
    page.on("request", (req) => {
      if (req.method() === "PUT") escrituras.push(req.url());
    });
    await page.goto(`/series/${serie.slug}/capitulo/capitulo-2`);
    await page.getByTestId("pagina-12").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("lector-posicion")).toContainText("13/30");
    await page.getByTestId("pagina-29").scrollIntoViewIfNeeded();
    await expect.poll(async () => (await posicionLocal(page, chapters[1].id))?.page ?? null).toBe(29);
    expect(escrituras).toEqual([]);
    expect(await prisma.progress.count()).toBe(0);
    expect(await prisma.chapterRead.count()).toBe(0);
  } finally {
    await images.close();
  }
});

/** Anota cada PUT de marca de Leído que sale del navegador. */
function marcasDeLeido(page: import("@playwright/test").Page) {
  const marcas: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "PUT" && req.url().includes("/read")) marcas.push(new URL(req.url()).pathname);
  });
  return marcas;
}

const leidos = async (page: import("@playwright/test").Page, slug: string) =>
  (await (await page.request.get(`/api/series/${slug}/progress`)).json()).read;

test("llegar a la última Página bajando marca el Capítulo como Leído con una sola petición y la lista del lector lo muestra", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await lectoraEnNavegador(page, page.request);
    const { serie } = await serieConLector(images);
    const marcas = marcasDeLeido(page);

    await page.goto(`/series/${serie.slug}/capitulo/capitulo-2`);
    await expect(page.getByTestId("pagina-0")).toBeAttached();
    // A mitad del Capítulo aún no.
    await page.getByTestId("pagina-20").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("lector-posicion")).toContainText("21/30");
    expect(marcas).toEqual([]);

    await page.getByTestId("pagina-29").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("lector-posicion")).toContainText("30/30");
    await expect.poll(() => leidos(page, serie.slug)).toEqual(["capitulo-2"]);

    // Irse y volver al final en la misma visita no repite la petición.
    await page.getByTestId("pagina-25").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("lector-posicion")).toContainText("26/30");
    const fin = page.getByRole("navigation", { name: "Fin del Capítulo" });
    await fin.scrollIntoViewIfNeeded();
    await expect(page.getByTestId("lector-posicion")).toContainText("30/30");
    expect(marcas).toEqual([`/api/series/${serie.slug}/chapters/capitulo-2/read`]);

    // La lista del lector muestra la marca, sin botones para marcar.
    await fin.getByRole("button", { name: "Capítulos" }).click();
    const lista = page.getByRole("dialog");
    await expect(lista.getByRole("link", { name: /^Capítulo 2\b/ })).toHaveAccessibleName(/Leído/);
    await expect(lista.getByRole("link", { name: /^Capítulo 1\b/ })).not.toHaveAccessibleName(/Leído/);
    await expect(lista.getByRole("button", { name: /leído|Acciones/i })).toHaveCount(0);
  } finally {
    await images.close();
  }
});

test("el salto de restauración a la última Página no marca Leído; volver a ella bajando sí", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await lectoraEnNavegador(page, page.request);
    const { serie, chapters } = await serieConLector(images);
    // Progreso de otro dispositivo en la última Página: el lector salta ahí.
    expect(
      (
        await page.request.put(`/api/series/${serie.slug}/progress`, {
          data: { chapterId: chapters[1].id, page: 29 },
        })
      ).status(),
    ).toBe(204);
    const marcas = marcasDeLeido(page);

    await page.goto(`/series/${serie.slug}/capitulo/capitulo-2`);
    await expect(page.getByTestId("lector-posicion")).toContainText("30/30");
    // Se roza hasta que el lector anota la posición en local (ya restauró):
    // seguir en la última Página no es llegar a ella.
    await expect
      .poll(async () => {
        await page.mouse.wheel(0, 40);
        return (await posicionLocal(page, chapters[1].id))?.page ?? null;
      })
      .toBe(29);
    expect(marcas).toEqual([]);
    expect(await leidos(page, serie.slug)).toEqual([]);

    await page.getByTestId("pagina-25").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("lector-posicion")).toContainText("26/30");
    await page.getByTestId("pagina-29").scrollIntoViewIfNeeded();
    await expect.poll(() => leidos(page, serie.slug)).toEqual(["capitulo-2"]);
  } finally {
    await images.close();
  }
});

test("un Capítulo ya Leído no vuelve a pedirse al llegar al final", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await lectoraEnNavegador(page, page.request);
    const { serie, chapters } = await serieConLector(images);
    expect((await page.request.put(`/api/series/${serie.slug}/chapters/capitulo-2/read`)).status()).toBe(204);
    const marcas = marcasDeLeido(page);

    await page.goto(`/series/${serie.slug}/capitulo/capitulo-2`);
    await expect(page.getByTestId("pagina-0")).toBeAttached();
    await page.getByTestId("pagina-29").scrollIntoViewIfNeeded();
    // La posición local en la última Página prueba que el lector la vio llegar.
    await expect.poll(async () => (await posicionLocal(page, chapters[1].id))?.page ?? null).toBe(29);
    expect(marcas).toEqual([]);
  } finally {
    await images.close();
  }
});

test("dos dispositivos: gana la última escritura y no se mezclan campos", async ({ browser }) => {
  const a = await browser.newContext();
  const b = await browser.newContext();
  try {
    await lectoraEnNavegador(await a.newPage(), a.request);
    // El segundo dispositivo entra con la misma cuenta.
    expect(
      (await signIn(b.request, { email: "ana@example.com", password: PASSWORD })).status(),
    ).toBe(200);
    const { serie, chapters } = await serieConCapitulos();

    // A escribe el Capítulo 2, Página 2; después B escribe el Capítulo 1,
    // Página 0. La fila debe quedar entera con lo de B, sin mezclar campos.
    expect(
      (
        await a.request.put(`/api/series/${serie.slug}/progress`, {
          data: { chapterId: chapters[1].id, page: 2 },
        })
      ).status(),
    ).toBe(204);
    expect(
      (
        await b.request.put(`/api/series/${serie.slug}/progress`, {
          data: { chapterId: chapters[0].id, page: 0 },
        })
      ).status(),
    ).toBe(204);

    const vistoPorA = await a.request.get(`/api/series/${serie.slug}/progress`);
    expect(await vistoPorA.json()).toEqual({ progress: { externalId: "capitulo-1", page: 0 }, read: [] });
    const vistoPorB = await b.request.get(`/api/series/${serie.slug}/progress`);
    expect(await vistoPorB.json()).toEqual({ progress: { externalId: "capitulo-1", page: 0 }, read: [] });
  } finally {
    await a.close();
    await b.close();
  }
});

test("el mismo dispositivo retoma la Página y el offset exacto dentro de ella", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await lectoraEnNavegador(page, page.request);
    const { serie } = await serieConLector(images);
    const url = `/series/${serie.slug}/capitulo/capitulo-2`;

    await page.goto(url);
    await expect(page.getByTestId("pagina-12")).toBeAttached();
    // Se deja el scroll a mitad de la Página 12: el offset no es 0.
    await page.evaluate(() => {
      const fig = document.querySelector<HTMLElement>("[data-testid='pagina-12']");
      if (fig) window.scrollTo(0, fig.offsetTop + 120);
    });
    await expect(page.getByTestId("lector-posicion")).toContainText("13/30");

    await page.reload();
    await expect(page.getByTestId("lector-posicion")).toContainText("13/30");
    // Mismo dispositivo: vuelve al offset dentro de la Página, no a su inicio. El píxel
    // absoluto no sirve: las Páginas de arriba cambian de alto al cargar su imagen.
    await expect
      .poll(() =>
        page.evaluate(
          () => window.scrollY - document.querySelector<HTMLElement>("[data-testid='pagina-12']")!.offsetTop,
        ),
      )
      .toBe(120);
  } finally {
    await images.close();
  }
});

test("al ocultar la pestaña el lector envía el Progreso sin esperar el throttle", async ({ page }) => {
  const images = await startImageFixture();
  try {
    const user = await lectoraEnNavegador(page, page.request);
    const { serie, chapters } = await serieConLector(images);
    await page.goto(`/series/${serie.slug}/capitulo/capitulo-2`);
    await expect(page.getByTestId("pagina-0")).toBeAttached();

    // Abrir no escribe (#40): bajar a la Página 5 cruza el umbral y escribe
    // ya. Después se salta lejos y se oculta la pestaña en el mismo instante:
    // el envío pendiente del throttle debe salir ya.
    await page.getByTestId("pagina-5").scrollIntoViewIfNeeded();
    await expect
      .poll(async () => {
        const row = await prisma.progress.findUnique({
          where: { userId_seriesId: { userId: user.id, seriesId: serie.id } },
        });
        return row?.page ?? null;
      })
      .toBe(5);
    await page.getByTestId("pagina-20").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("lector-posicion")).toContainText("21/30");
    await ocultarPestana(page);

    await expect
      .poll(async () => {
        const row = await prisma.progress.findUnique({
          where: { userId_seriesId: { userId: user.id, seriesId: serie.id } },
        });
        return row?.page ?? null;
      }, { timeout: 2_000 })
      .toBe(20);
    expect(
      (
        await prisma.progress.findUniqueOrThrow({
          where: { userId_seriesId: { userId: user.id, seriesId: serie.id } },
        })
      ).chapterId,
    ).toBe(chapters[1].id);
  } finally {
    await images.close();
  }
});

test("la home muestra «Continúa leyendo» con hasta 10 Series ordenadas por updatedAt desc solo con sesión", async ({ browser, request }) => {
  const user = await lectora(request);
  // 12 Series con Progreso; la home debe mostrar solo 10 y en orden de
  // escritura más reciente primero.
  const slugs: string[] = [];
  for (let i = 0; i < 12; i++) {
    const slug = `serie-${String(i).padStart(2, "0")}`;
    slugs.push(slug);
    const serie = await seedSeries({
      slug,
      title: `Serie ${i}`,
      titleNormalized: `serie ${i}`,
    });
    const source =
      (await prisma.source.findUnique({ where: { slug: "fake" } })) ??
      (await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } }));
    const chapter = await prisma.chapter.create({
      data: {
        seriesId: serie.id,
        sourceId: source.id,
        externalId: `${slug}-cap-1`,
        number: 1,
        publishedAt: new Date("2026-01-01T12:00:00.000Z"),
      },
    });
    await request.put(`/api/series/${serie.slug}/progress`, {
      data: { chapterId: chapter.id, page: 0 },
    });
  }

  // Sin sesión: no aparece la sección.
  const anon = await browser.newContext();
  try {
    const anonPage = await anon.newPage();
    await anonPage.goto("/");
    await expect(anonPage.getByText("Continúa leyendo")).toHaveCount(0);
  } finally {
    await anon.close();
  }

  // Con sesión: aparecen 10 tarjetas y el orden es el inverso al creado
  // (última escritura primero).
  const ctx = await browser.newContext();
  try {
    const cookies = await request.storageState();
    if (cookies.cookies.length > 0) {
      await ctx.addCookies(cookies.cookies);
    }
    const page = await ctx.newPage();
    await page.goto("/");
    const heading = page.getByRole("heading", { level: 2, name: "Continúa leyendo" });
    await expect(heading).toBeVisible();
    const links = page.locator("a[data-testid^='continuar-']");
    await expect(links).toHaveCount(10);
    const firstHref = await links.first().getAttribute("href");
    expect(firstHref).toBe(`/series/${slugs.at(-1)}/capitulo/${slugs.at(-1)}-cap-1`);
  } finally {
    await ctx.close();
  }
});

test("la tarjeta de «Continúa leyendo» muestra el Capítulo del Progreso y abre el lector en la Página guardada", async ({ page }) => {
  const images = await startImageFixture();
  try {
    await lectoraEnNavegador(page, page.request);
    const { serie, chapters } = await serieConLector(images);
    // El Usuario va por la Página 13 del Capítulo 2; el último publicado es el 3.
    expect(
      (
        await page.request.put(`/api/series/${serie.slug}/progress`, {
          data: { chapterId: chapters[1].id, page: 12 },
        })
      ).status(),
    ).toBe(204);

    await page.goto("/");
    const tarjeta = page.getByTestId(`continuar-${serie.slug}`);
    await expect(tarjeta).toHaveAttribute("href", `/series/${serie.slug}/capitulo/capitulo-2`);
    await expect(tarjeta).toContainText("Capítulo 2");
    await expect(tarjeta).not.toContainText("Capítulo 3");
    // El estado de la Serie sí; la fecha del último Capítulo publicado, no.
    await expect(tarjeta).toContainText("En emisión");
    await expect(tarjeta.locator("time")).toHaveCount(0);

    await tarjeta.click();
    await expect(page).toHaveURL(`/series/${serie.slug}/capitulo/capitulo-2`);
    await expect(page.getByTestId("lector-posicion")).toContainText("13/30");
  } finally {
    await images.close();
  }
});

test("la tarjeta de «Continúa leyendo» lleva una barra de avance por Páginas, también con un Progreso ya guardado", async ({ page }) => {
  const images = await startImageFixture();
  try {
    const user = await lectoraEnNavegador(page, page.request);
    const { serie, chapters } = await serieConLector(images);
    // Progreso guardado antes de #39: la fila no sabe el total de Páginas.
    await prisma.progress.create({
      data: { userId: user.id, seriesId: serie.id, chapterId: chapters[1].id, page: 8 },
    });

    await page.goto("/");
    const tarjeta = page.getByTestId(`continuar-${serie.slug}`);
    const barra = tarjeta.getByRole("progressbar");
    await expect(barra).toHaveAttribute("aria-valuetext", "Página 9 de 30");
    await expect(barra).toHaveAttribute("aria-valuenow", "9");
    await expect(barra).toHaveAttribute("aria-valuemax", "30");
    // El avance forma parte del nombre de la tarjeta: se oye al llegar a ella.
    await expect(tarjeta).toHaveAccessibleName(/Capítulo 2.*Página 9 de 30/);
  } finally {
    await images.close();
  }
});

test("con el Capítulo del Progreso Leído, la tarjeta ofrece el siguiente sin barra y abre su lector en la primera Página; desmarcarlo la devuelve", async ({ page }) => {
  const images = await startImageFixture();
  try {
    const user = await lectoraEnNavegador(page, page.request);
    const { serie, chapters } = await serieConLector(images);
    await prisma.page.createMany({
      data: Array.from({ length: 5 }, (_, position) => ({
        chapterId: chapters[2].id,
        position,
        sourceUrl: images.url(`/academia/capitulo-3/${position}.png`),
      })),
    });
    await prisma.progress.create({
      data: { userId: user.id, seriesId: serie.id, chapterId: chapters[1].id, page: 8 },
    });
    const read = `/api/series/${serie.slug}/chapters/capitulo-2/read`;
    const tarjeta = page.getByTestId(`continuar-${serie.slug}`);

    expect((await page.request.put(read)).status()).toBe(204);
    await page.goto("/");
    await expect(tarjeta).toHaveAttribute("href", `/series/${serie.slug}/capitulo/capitulo-3`);
    await expect(tarjeta).toContainText("Capítulo 3");
    await expect(tarjeta.getByRole("progressbar")).toHaveCount(0);

    // Desmarcarlo la devuelve a su Capítulo, con su barra.
    expect((await page.request.delete(read)).status()).toBe(204);
    await page.goto("/");
    await expect(tarjeta).toHaveAttribute("href", `/series/${serie.slug}/capitulo/capitulo-2`);
    await expect(tarjeta.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "Página 9 de 30");

    // Marcado otra vez: abre el lector del siguiente en su primera Página.
    expect((await page.request.put(read)).status()).toBe(204);
    await page.goto("/");
    await tarjeta.click();
    await expect(page).toHaveURL(`/series/${serie.slug}/capitulo/capitulo-3`);
    await expect(page.getByTestId("lector-posicion")).toContainText("1/5");
  } finally {
    await images.close();
  }
});

test("al día en una Serie, su tarjeta no aparece; al ingerir un Capítulo nuevo vuelve apuntando a él", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const { serie, chapters } = await serieConCapitulos();
  await prisma.progress.create({
    data: { userId: user.id, seriesId: serie.id, chapterId: chapters[2].id, page: 0 },
  });
  expect((await page.request.put(`/api/series/${serie.slug}/chapters/capitulo-3/read`)).status()).toBe(204);

  // La home se renderiza en el servidor: tras `goto` el HTML ya está completo.
  await page.goto("/");
  await expect(page.getByTestId(`continuar-${serie.slug}`)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2, name: "Continúa leyendo" })).toHaveCount(0);

  const link = await prisma.seriesSource.findFirstOrThrow({ where: { seriesId: serie.id } });
  await prisma.chapter.create({
    data: {
      seriesId: serie.id,
      sourceId: link.sourceId,
      externalId: "capitulo-4",
      number: 4,
      publishedAt: new Date("2026-01-04T12:00:00.000Z"),
    },
  });
  await page.goto("/");
  const tarjeta = page.getByTestId(`continuar-${serie.slug}`);
  await expect(tarjeta).toHaveAttribute("href", `/series/${serie.slug}/capitulo/capitulo-4`);
  await expect(tarjeta).toContainText("Capítulo 4");
});

test("las Series al día no ocupan los 10 lugares de «Continúa leyendo»", async ({ page }) => {
  await lectoraEnNavegador(page, page.request);
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  const slugs: string[] = [];
  for (let i = 0; i < 11; i++) {
    const slug = `serie-${String(i).padStart(2, "0")}`;
    slugs.push(slug);
    const serie = await seedSeries({ slug, title: `Serie ${i}`, titleNormalized: `serie ${i}` });
    const chapter = await prisma.chapter.create({
      data: { seriesId: serie.id, sourceId: source.id, externalId: `${slug}-cap-1`, number: 1 },
    });
    const saved = await page.request.put(`/api/series/${slug}/progress`, {
      data: { chapterId: chapter.id, page: 0 },
    });
    expect(saved.status()).toBe(204);
  }
  // La más reciente queda al día: no ocupa lugar y entra la más antigua.
  expect(
    (await page.request.put(`/api/series/${slugs[10]}/chapters/${slugs[10]}-cap-1/read`)).status(),
  ).toBe(204);

  await page.goto("/");
  const links = page.locator("a[data-testid^='continuar-']");
  await expect(links).toHaveCount(10);
  await expect(page.getByTestId(`continuar-${slugs[10]}`)).toHaveCount(0);
  await expect(links.first()).toHaveAttribute("data-testid", `continuar-${slugs[9]}`);
  await expect(links.last()).toHaveAttribute("data-testid", `continuar-${slugs[0]}`);
});

test("una Serie marcada no aparece en «Continúa leyendo» ni ocupa uno de los 10 lugares (#44)", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  const slugs: string[] = [];
  for (let i = 0; i < 11; i++) {
    const slug = `serie-${String(i).padStart(2, "0")}`;
    slugs.push(slug);
    const serie = await seedSeries({ slug, title: `Serie ${i}`, titleNormalized: `serie ${i}` });
    const chapter = await prisma.chapter.create({
      data: { seriesId: serie.id, sourceId: source.id, externalId: `${slug}-cap-1`, number: 1 },
    });
    expect(
      (await page.request.put(`/api/series/${slug}/progress`, {
        data: { chapterId: chapter.id, page: 0 },
      })).status(),
    ).toBe(204);
  }
  // La más reciente se retiró: su tarjeta desaparece y entra la más antigua.
  await prisma.series.update({ where: { slug: slugs[10] }, data: { deletedAt: new Date() } });

  await page.goto("/");
  const links = page.locator("a[data-testid^='continuar-']");
  await expect(links).toHaveCount(10);
  await expect(page.getByTestId(`continuar-${slugs[10]}`)).toHaveCount(0);
  await expect(links.first()).toHaveAttribute("data-testid", `continuar-${slugs[9]}`);
  await expect(links.last()).toHaveAttribute("data-testid", `continuar-${slugs[0]}`);

  // El Progreso sigue en la base: si la Serie vuelve, la tarjeta reaparece.
  expect(
    await prisma.progress.count({ where: { userId: user.id, series: { slug: slugs[10] } } }),
  ).toBe(1);
});

test("marcar a mano otros Capítulos no crea ni mueve tarjetas de «Continúa leyendo»", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const { serie, chapters } = await serieConCapitulos();
  const otra = await seedSeries({ slug: "otra-serie", title: "Otra Serie", titleNormalized: "otra serie" });
  const source = await prisma.source.findUniqueOrThrow({ where: { slug: "fake" } });
  await prisma.chapter.create({
    data: { seriesId: otra.id, sourceId: source.id, externalId: "capitulo-1", number: 1 },
  });
  await prisma.progress.create({
    data: { userId: user.id, seriesId: serie.id, chapterId: chapters[1].id, page: 1 },
  });

  // Otros Capítulos de la Serie con Progreso, y uno de una Serie sin Progreso.
  for (const url of [
    `/api/series/${serie.slug}/chapters/capitulo-1/read`,
    `/api/series/${serie.slug}/chapters/capitulo-3/read`,
    `/api/series/otra-serie/chapters/capitulo-1/read`,
  ]) {
    expect((await page.request.put(url)).status()).toBe(204);
  }

  await page.goto("/");
  const tarjeta = page.getByTestId(`continuar-${serie.slug}`);
  await expect(tarjeta).toHaveAttribute("href", `/series/${serie.slug}/capitulo/capitulo-2`);
  await expect(tarjeta.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "Página 2 de 3");
  await expect(page.getByTestId("continuar-otra-serie")).toHaveCount(0);
});

test("la tarjeta ofrece el primer Capítulo no Leído tras el del Progreso: marcar el ofrecido la mueve y con todos Leídos se oculta", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const { serie, chapters } = await serieConCapitulos();
  await prisma.progress.create({
    data: { userId: user.id, seriesId: serie.id, chapterId: chapters[0].id, page: 0 },
  });
  const read = (n: number) => `/api/series/${serie.slug}/chapters/capitulo-${n}/read`;
  const tarjeta = page.getByTestId(`continuar-${serie.slug}`);

  expect((await page.request.put(read(1))).status()).toBe(204);
  expect((await page.request.put(read(2))).status()).toBe(204);
  await page.goto("/");
  await expect(tarjeta).toHaveAttribute("href", `/series/${serie.slug}/capitulo/capitulo-3`);

  expect((await page.request.put(read(3))).status()).toBe(204);
  await page.goto("/");
  await expect(tarjeta).toHaveCount(0);
});
