import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { verifiedUser } from "./support/auth";
import { seedSeries } from "./support/seed";

const PASSWORD = "contrasena-larga-123";

async function lectora(request: Parameters<typeof verifiedUser>[0]) {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  await verifiedUser(request, input);
  return prisma.user.findUniqueOrThrow({ where: { email: input.email } });
}

test("POST /api/collections crea una Colección vacía y responde 201 con id y name", async ({ request }) => {
  const user = await lectora(request);
  const response = await request.post("/api/collections", { data: { name: "Isekai" } });
  expect(response.status()).toBe(201);
  const body = await response.json();
  expect(body.name).toBe("Isekai");
  expect(typeof body.id).toBe("string");
  const row = await prisma.collection.findUniqueOrThrow({ where: { id: body.id } });
  expect(row.userId).toBe(user.id);
  expect(await prisma.collectionSeries.count({ where: { collectionId: body.id } })).toBe(0);
});

test("nombre vacío, solo espacios o de más de 60 caracteres devuelve 400 sin crear nada", async ({ request }) => {
  const user = await lectora(request);
  for (const name of ["", "   ", "x".repeat(61), 42, null]) {
    const response = await request.post("/api/collections", { data: { name } });
    expect(response.status()).toBe(400);
    expect((await response.json()).error).toBeTruthy();
  }
  // Sin nombre también es 400.
  expect((await request.post("/api/collections", { data: {} })).status()).toBe(400);
  expect(await prisma.collection.count({ where: { userId: user.id } })).toBe(0);
});

test("nombre repetido devuelve 409 pero la comparación es exacta: Isekai e isekai son distintas", async ({ request }) => {
  const user = await lectora(request);
  expect((await request.post("/api/collections", { data: { name: "Isekai" } })).status()).toBe(201);
  const dup = await request.post("/api/collections", { data: { name: "Isekai" } });
  expect(dup.status()).toBe(409);
  expect((await dup.json()).error).toBeTruthy();
  // Otro Usuario puede usar el mismo nombre.
  expect((await request.post("/api/collections", { data: { name: "isekai" } })).status()).toBe(201);
  expect(await prisma.collection.count({ where: { userId: user.id } })).toBe(2);
});

test("el tope de 20 Colecciones por Usuario responde 409 con el motivo", async ({ request }) => {
  const user = await lectora(request);
  for (let i = 1; i <= 20; i++) {
    expect((await request.post("/api/collections", { data: { name: `Lista ${i}` } })).status()).toBe(201);
  }
  const over = await request.post("/api/collections", { data: { name: "La 21" } });
  expect(over.status()).toBe(409);
  expect((await over.json()).error).toContain("20");
  expect(await prisma.collection.count({ where: { userId: user.id } })).toBe(20);
});

test("sin sesión todos los métodos responden 401 JSON", async ({ browser }) => {
  const anon = await browser.newContext();
  try {
    const created = await anon.request.post("/api/collections", { data: { name: "isekai" } });
    expect(created.status()).toBe(401);
    expect((await created.json()).error).toBeTruthy();
    for (const response of [
      await anon.request.patch("/api/collections/x", { data: { name: "otra" } }),
      await anon.request.delete("/api/collections/x"),
      await anon.request.post("/api/collections/x/series/y"),
      await anon.request.delete("/api/collections/x/series/y"),
    ]) {
      expect(response.status()).toBe(401);
      expect((await response.json()).error).toBeTruthy();
    }
  } finally {
    await anon.close();
  }
});

test("PATCH renombra y DELETE borra la Colección sin tocar las Series", async ({ request }) => {
  const user = await lectora(request);
  const serie = await seedSeries();
  const created = await request.post("/api/collections", { data: { name: "Isekai" } });
  const { id } = await created.json();
  expect((await request.post(`/api/collections/${id}/series/${serie.id}`)).status()).toBe(204);

  const renamed = await request.patch(`/api/collections/${id}`, { data: { name: "Para un viernes" } });
  expect(renamed.status()).toBe(200);
  expect(await renamed.json()).toMatchObject({ id, name: "Para un viernes" });

  // Renombrar al nombre que ya tiene no es duplicado.
  expect((await request.patch(`/api/collections/${id}`, { data: { name: "Para un viernes" } })).status()).toBe(200);
  // Nombre inválido → 400; repetido con otra Colección → 409.
  expect((await request.patch(`/api/collections/${id}`, { data: { name: "  " } })).status()).toBe(400);
  const other = await (await request.post("/api/collections", { data: { name: "Isekai" } })).json();
  expect((await request.patch(`/api/collections/${other.id}`, { data: { name: "Para un viernes" } })).status()).toBe(409);

  expect((await request.delete(`/api/collections/${id}`)).status()).toBe(204);
  expect(await prisma.collection.count({ where: { id } })).toBe(0);
  expect(await prisma.collectionSeries.count({ where: { collectionId: id } })).toBe(0);
  expect(await prisma.series.count({ where: { id: serie.id } })).toBe(1);
  expect(await prisma.collection.count({ where: { userId: user.id } })).toBe(1);
});

test("POST por Serie añade al final, es idempotente y DELETE compacta posiciones", async ({ request }) => {
  await lectora(request);
  const series = [];
  for (const n of [1, 2, 3]) {
    series.push(
      await seedSeries({ slug: `serie-${n}`, title: `Serie ${n}`, titleNormalized: `serie ${n}` }),
    );
  }
  const { id } = await (await request.post("/api/collections", { data: { name: "Isekai" } })).json();
  const url = (seriesId: string) => `/api/collections/${id}/series/${seriesId}`;

  for (const serie of series) {
    expect((await request.post(url(serie.id))).status()).toBe(204);
  }
  const positions = async () =>
    (
      await prisma.collectionSeries.findMany({
        where: { collectionId: id },
        orderBy: { position: "asc" },
        select: { seriesId: true, position: true, addedAt: true },
      })
    ).map((row) => [row.seriesId, row.position]);
  expect(await positions()).toEqual([
    [series[0].id, 1],
    [series[1].id, 2],
    [series[2].id, 3],
  ]);

  // Duplicado: 204 sin mover la Serie al final ni tocar su fecha.
  const before = await prisma.collectionSeries.findUniqueOrThrow({
    where: { collectionId_seriesId: { collectionId: id, seriesId: series[0].id } },
  });
  expect((await request.post(url(series[0].id))).status()).toBe(204);
  const after = await prisma.collectionSeries.findUniqueOrThrow({
    where: { collectionId_seriesId: { collectionId: id, seriesId: series[0].id } },
  });
  expect(after.position).toBe(before.position);
  expect(after.addedAt.getTime()).toBe(before.addedAt.getTime());

  // Quitar la del medio compacta a 1..N; repetirlo sigue en 204.
  expect((await request.delete(url(series[1].id))).status()).toBe(204);
  expect(await positions()).toEqual([
    [series[0].id, 1],
    [series[2].id, 2],
  ]);
  expect((await request.delete(url(series[1].id))).status()).toBe(204);
  expect(await prisma.series.count()).toBe(3);
});

test("el tope de 100 Series por Colección responde 409 con el motivo", async ({ request }) => {
  await lectora(request);
  const { id } = await (await request.post("/api/collections", { data: { name: "Isekai" } })).json();
  for (let n = 1; n <= 100; n++) {
    const serie = await seedSeries({ slug: `serie-${n}`, title: `Serie ${n}`, titleNormalized: `serie ${n}` });
    expect((await request.post(`/api/collections/${id}/series/${serie.id}`)).status()).toBe(204);
  }
  const extra = await seedSeries({ slug: "serie-101", title: "Serie 101", titleNormalized: "serie 101" });
  const over = await request.post(`/api/collections/${id}/series/${extra.id}`);
  expect(over.status()).toBe(409);
  expect((await over.json()).error).toContain("100");
  expect(await prisma.collectionSeries.count({ where: { collectionId: id } })).toBe(100);
  // Una Serie que ya estaba sigue siendo idempotente aunque la Colección esté llena.
  const first = await prisma.series.findUniqueOrThrow({ where: { slug: "serie-1" } });
  expect((await request.post(`/api/collections/${id}/series/${first.id}`)).status()).toBe(204);
});

test("mutar una Colección ajena responde 404 en todos los métodos, como si no existiera", async ({ request, browser }) => {
  await lectora(request);
  const serie = await seedSeries();
  const { id } = await (await request.post("/api/collections", { data: { name: "Isekai" } })).json();
  // Otro Usuario con su propio contexto: registrar sobre la sesión de ana
  // choca con el Origin que Better Auth exige en todo POST con cookie.
  const otra = await browser.newContext();
  try {
    await verifiedUser(otra.request, {
      email: "bea@example.com",
      password: PASSWORD,
      username: "bea_lectora",
    });
    for (const response of [
      await otra.request.patch(`/api/collections/${id}`, { data: { name: "Robada" } }),
      await otra.request.delete(`/api/collections/${id}`),
      await otra.request.post(`/api/collections/${id}/series/${serie.id}`),
      await otra.request.delete(`/api/collections/${id}/series/${serie.id}`),
    ]) {
      expect(response.status()).toBe(404);
      expect((await response.json()).error).toBeTruthy();
    }
  } finally {
    await otra.close();
  }
  // Nada cambió en la Colección de ana.
  const row = await prisma.collection.findUniqueOrThrow({ where: { id } });
  expect(row.name).toBe("Isekai");
  expect(await prisma.collectionSeries.count({ where: { collectionId: id } })).toBe(0);
});

/** Registra y verifica abriendo el enlace real del email en el navegador. */
async function lectoraEnNavegador(
  page: import("@playwright/test").Page,
  request: import("@playwright/test").APIRequestContext,
) {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  const { signUp, lastEmailTo, linkFrom } = await import("./support/auth");
  expect((await signUp(request, input)).status()).toBe(200);
  const url = linkFrom(await lastEmailTo(request, input.email));
  expect((await page.goto(url))?.status()).toBe(200);
  return prisma.user.findUniqueOrThrow({ where: { email: input.email } });
}

test("la sección Colecciones aparece siempre con su estado vacío aunque no haya ninguna", async ({ page }) => {
  await lectoraEnNavegador(page, page.request);
  await page.goto("/biblioteca");
  await expect(page.getByRole("heading", { name: "Colecciones" })).toBeVisible();
  await expect(page.getByText("Crear tu primera Colección")).toBeVisible();
  await expect(page.getByRole("button", { name: "Nueva Colección" })).toBeVisible();
  // Seguimientos sigue debajo, con su propio estado vacío.
  await expect(page.getByRole("heading", { name: "Seguimientos" })).toBeVisible();
  await expect(page.getByText("Aún no sigues ninguna Serie")).toBeVisible();
});

test("crear desde la Biblioteca abre la Colección en Editar con el buscador listo y la tarjeta cuenta solo Series visibles (#45, #49)", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  await page.goto("/biblioteca");
  await page.getByTestId("nueva-coleccion").click();
  // El nombre se pide en un diálogo: teclado real, no `fill` (los overlays se tragaban teclas).
  const campo = page.getByTestId("nombre-coleccion");
  await campo.click();
  await page.keyboard.type("Isekai", { delay: 20 });
  await expect(campo).toHaveValue("Isekai");
  await page.getByTestId("crear-coleccion").click();
  await expect(page).toHaveURL(/\/biblioteca\/colecciones\/[^/?]+\?editar$/);
  // Lo siguiente es añadir Series: el buscador ya tiene el foco.
  await expect(page.getByTestId("buscador-coleccion")).toBeFocused();

  const collection = await prisma.collection.findUniqueOrThrow({
    where: { userId_name: { userId: user.id, name: "Isekai" } },
  });
  // Dos Series visibles y una retirada: el recuento ignora el hueco (#44).
  const visible = await seedSeries();
  const otra = await seedSeries({ slug: "otra-serie", title: "Otra Serie", titleNormalized: "otra serie" });
  const retirada = await seedSeries({
    slug: "retirada",
    title: "Retirada",
    titleNormalized: "retirada",
    deletedAt: new Date(),
  });
  await prisma.collectionSeries.createMany({
    data: [
      { collectionId: collection.id, seriesId: visible.id, position: 1 },
      { collectionId: collection.id, seriesId: retirada.id, position: 2 },
      { collectionId: collection.id, seriesId: otra.id, position: 3 },
    ],
  });

  await page.goto("/biblioteca");
  const card = page.getByTestId(`coleccion-${collection.id}`);
  await expect(card).toContainText("Isekai");
  await expect(card).toContainText("2 Series");
  await expect(card).toHaveAttribute("href", `/biblioteca/colecciones/${collection.id}`);
});

test("cada Colección de la Biblioteca es un mini-mazo de hasta tres portadas, sin huecos grises (#49)", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const series = [];
  for (const n of [1, 2, 3, 4]) {
    series.push(
      await seedSeries({
        slug: `serie-${n}`,
        title: `Serie ${n}`,
        titleNormalized: `serie ${n}`,
        coverSourceUrl: `https://cdn.example/serie-${n}.jpg`,
      }),
    );
  }
  const retirada = await seedSeries({
    slug: "retirada",
    title: "Retirada",
    titleNormalized: "retirada",
    coverSourceUrl: "https://cdn.example/retirada.jpg",
    deletedAt: new Date(),
  });
  // Vacía, una, dos (más un hueco que no cuenta) y cuatro Series visibles.
  const conSeries = async (name: string, ids: string[]) => {
    const collection = await prisma.collection.create({ data: { userId: user.id, name } });
    await prisma.collectionSeries.createMany({
      data: ids.map((seriesId, i) => ({ collectionId: collection.id, seriesId, position: i + 1 })),
    });
    return page.getByTestId(`coleccion-${collection.id}`);
  };
  const vacia = await conSeries("Vacía", []);
  const una = await conSeries("Una", [series[0].id]);
  const dos = await conSeries("Dos", [retirada.id, series[1].id, series[0].id]);
  const cuatro = await conSeries("Cuatro", series.map((serie) => serie.id));

  await page.goto("/biblioteca");
  await expect(vacia.locator("img")).toHaveCount(0);
  await expect(vacia).toContainText("Vacía");
  await expect(vacia).toContainText("0 Series");
  await expect(una.locator("img")).toHaveCount(1);
  await expect(una).toContainText("1 Serie");
  await expect(dos.locator("img")).toHaveCount(2);
  await expect(dos).toContainText("2 Series");
  // Delante va la primera Serie visible en el orden curado.
  await expect(dos.locator("img").last()).toHaveAttribute("src", "/api/covers/serie-2");
  await expect(cuatro.locator("img")).toHaveCount(3);
  await expect(cuatro).toContainText("4 Series");
  // La tarjeta mide lo mismo que una portada de Seguimientos: proporción 2:3.
  const caja = await cuatro.getByTestId("mini-mazo").boundingBox();
  expect(caja && Math.round((caja.height / caja.width) * 100) / 100).toBe(1.5);

  // «Nueva Colección» vive dentro de la propia rejilla.
  await expect(page.getByRole("list").filter({ has: cuatro }).getByRole("button", { name: "Nueva Colección" })).toBeVisible();
});

/** Serie con vínculo a la Fuente falsa, como la ingesta la deja. */
async function serieConVinculo() {
  const serie = await seedSeries();
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.seriesSource.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" },
  });
  return serie;
}

test("el panel de la página de Serie crea una Colección y añade la Serie en un solo gesto, sin diálogo aparte (#45, #49)", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const serie = await serieConVinculo();
  await page.goto(`/series/${serie.slug}`);
  const boton = page.getByTestId("colecciones-serie");
  await expect(boton).toHaveText("Colecciones");
  await boton.click();
  const panel = page.getByRole("dialog");
  await expect(panel).toContainText("Aún no tienes Colecciones");
  // Teclado real, no `fill`: dentro de un Menu el campo perdía las teclas
  // (FocusScope + typeahead). En el panel, el campo vive en el mismo diálogo.
  const campo = panel.getByTestId("nombre-coleccion-menu");
  await campo.click();
  await page.keyboard.type("Isekai", { delay: 20 });
  await expect(campo).toHaveValue("Isekai");
  await panel.getByTestId("crear-coleccion-menu").click();

  // El panel sigue abierto, con la Colección nueva marcada y el campo vacío.
  await expect(panel.getByRole("checkbox", { name: "Isekai" })).toBeChecked();
  await expect(campo).toHaveValue("");
  await expect(boton).toHaveText("En 1 Colección");
  const collection = await prisma.collection.findUniqueOrThrow({
    where: { userId_name: { userId: user.id, name: "Isekai" } },
  });
  await expect
    .poll(() =>
      prisma.collectionSeries.count({ where: { collectionId: collection.id, seriesId: serie.id } }),
    )
    .toBe(1);
  // Añadir no crea Seguimiento: los conceptos siguen separados.
  expect(await prisma.follow.count({ where: { userId: user.id, seriesId: serie.id } })).toBe(0);

  // Los errores se quedan en el panel: un nombre repetido no crea otra.
  await campo.click();
  await page.keyboard.type("Isekai", { delay: 20 });
  await panel.getByTestId("crear-coleccion-menu").click();
  await expect(panel.getByText("Ya tienes una Colección con ese nombre")).toBeVisible();
  expect(await prisma.collection.count({ where: { userId: user.id } })).toBe(1);
});

test("el panel marca y desmarca varias Colecciones seguidas sin cerrarse y el botón dice en cuántas está (#45, #49)", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const serie = await serieConVinculo();
  const isekai = await prisma.collection.create({ data: { userId: user.id, name: "Isekai" } });
  const viernes = await prisma.collection.create({ data: { userId: user.id, name: "Para un viernes" } });
  await page.goto(`/series/${serie.slug}`);
  const boton = page.getByTestId("colecciones-serie");
  await boton.click();
  const panel = page.getByRole("dialog");
  const casilla = (name: string) => panel.getByRole("checkbox", { name });

  // Cada fila enseña su mini-mazo, su nombre y cuántas Series lleva.
  await expect(panel.getByText("0 Series")).toHaveCount(2);
  await panel.getByText("Isekai", { exact: true }).click();
  await expect(casilla("Isekai")).toBeChecked();
  // El panel sigue abierto: la segunda se marca sin reabrirlo, también con el teclado.
  await casilla("Para un viernes").focus();
  await page.keyboard.press("Space");
  await expect(casilla("Para un viernes")).toBeChecked();
  await expect(panel.getByText("1 Serie", { exact: true })).toHaveCount(2);
  await expect(boton).toHaveText("En 2 Colecciones");
  await expect
    .poll(() => prisma.collectionSeries.count({ where: { seriesId: serie.id } }))
    .toBe(2);

  // Volver a marcarla la quita; el panel sigue abierto.
  await panel.getByText("Isekai", { exact: true }).click();
  await expect(casilla("Isekai")).not.toBeChecked();
  await expect(boton).toHaveText("En 1 Colección");
  await expect
    .poll(() =>
      prisma.collectionSeries.count({ where: { collectionId: isekai.id, seriesId: serie.id } }),
    )
    .toBe(0);
  expect(
    await prisma.collectionSeries.count({ where: { collectionId: viernes.id, seriesId: serie.id } }),
  ).toBe(1);

  // Escape cierra y devuelve el foco al botón; al reabrir, el estado viene del servidor.
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(boton).toBeFocused();
  await page.reload();
  await expect(boton).toHaveText("En 1 Colección");
  await boton.click();
  await expect(casilla("Para un viernes")).toBeChecked();
  await expect(casilla("Isekai")).not.toBeChecked();
});

test("el tope de Colecciones se muestra en el diálogo de crear de la Biblioteca", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  await prisma.collection.createMany({
    data: Array.from({ length: 20 }, (_, i) => ({ userId: user.id, name: `Lista ${i + 1}` })),
  });
  await page.goto("/biblioteca");
  await page.getByTestId("nueva-coleccion").click();
  await page.getByTestId("nombre-coleccion").fill("La 21");
  await page.getByTestId("crear-coleccion").click();
  // El motivo del servidor aparece donde ocurrió y no navega a ninguna parte.
  await expect(page.getByText("Has alcanzado el tope de 20 Colecciones")).toBeVisible();
  await expect(page).toHaveURL(/\/biblioteca$/);
  expect(await prisma.collection.count({ where: { userId: user.id } })).toBe(20);
});

test("el nombre repetido se muestra en el diálogo de crear sin crear otra Colección", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  await prisma.collection.create({ data: { userId: user.id, name: "Isekai" } });
  await page.goto("/biblioteca");
  await page.getByTestId("nueva-coleccion").click();
  await page.getByTestId("nombre-coleccion").fill("Isekai");
  await page.getByTestId("crear-coleccion").click();
  await expect(page.getByText("Ya tienes una Colección con ese nombre")).toBeVisible();
  expect(await prisma.collection.count({ where: { userId: user.id, name: "Isekai" } })).toBe(1);
});

test("un visitante no ve el control de Colecciones en la página de Serie ni en el lector", async ({ page }) => {
  const serie = await serieConVinculo();
  const source = await prisma.source.findUniqueOrThrow({ where: { slug: "fake" } });
  await prisma.chapter.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "capitulo-1", number: 1 },
  });
  await page.goto(`/series/${serie.slug}`);
  await expect(page.getByTestId("colecciones-serie")).toHaveCount(0);
  await page.goto(`/series/${serie.slug}/capitulo/capitulo-1`);
  await expect(page.getByTestId("colecciones-serie")).toHaveCount(0);
});

test("la tarjeta de Colección abre su vitrina; vacía, «Añadir Series» entra en Editar con el buscador listo (#46, #49)", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const collection = await prisma.collection.create({ data: { userId: user.id, name: "Isekai" } });
  await page.goto("/biblioteca");
  await page.getByTestId(`coleccion-${collection.id}`).click();
  await expect(page).toHaveURL(`/biblioteca/colecciones/${collection.id}`);
  await expect(page.getByRole("heading", { name: "Isekai", level: 1 })).toBeVisible();
  // Vitrina: sin herramientas de edición a la vista.
  await expect(page.getByTestId("buscador-coleccion")).toHaveCount(0);

  await page.getByRole("link", { name: "Añadir Series" }).click();
  await expect(page).toHaveURL(`/biblioteca/colecciones/${collection.id}?editar`);
  await expect(page.getByTestId("buscador-coleccion")).toBeFocused();
  await expect(page.getByTestId("nombre-coleccion-pagina")).toHaveValue("Isekai");
  await expect(page.getByText("Añade Series para empezar.")).toBeVisible();
});

test("la página privada abre en vitrina con el hueco en su posición; Editar y Listo cambian el modo y sobreviven a recargar (#49)", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const { collection, visible, retirada, otra } = await coleccionConHueco(user.id);
  const url = `/biblioteca/colecciones/${collection.id}`;
  await page.goto("/biblioteca");
  await page.goto(url);

  // La misma vitrina que recibe el enlace, con el hueco gris en su posición y sin enlace.
  const tarjetas = page.locator('[data-testid^="tarjeta-"]');
  expect(await tarjetas.evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-testid")))).toEqual([
    `tarjeta-${visible.slug}`,
    `tarjeta-hueco-${retirada.id}`,
    `tarjeta-${otra.slug}`,
  ]);
  const hueco = page.getByTestId(`tarjeta-hueco-${retirada.id}`);
  await expect(hueco).toContainText("02 / 03");
  await expect(hueco).toContainText("Serie no disponible");
  await expect(hueco.getByRole("link")).toHaveCount(0);
  await expect(page.getByText("2 Series · +1 no disponible")).toBeVisible();
  await expect(page.getByTestId("buscador-coleccion")).toHaveCount(0);
  await expect(page.locator('[data-testid^="quitar-"]')).toHaveCount(0);

  // «Editar» vive en la URL: recargar no saca del modo.
  await page.getByRole("link", { name: "Editar" }).click();
  await expect(page).toHaveURL(`${url}?editar`);
  await expect(page.getByTestId("buscador-coleccion")).toBeVisible();
  await expect(page.getByTestId(`asa-${visible.slug}`)).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("buscador-coleccion")).toBeVisible();

  // «Listo» vuelve a la vitrina y reemplaza la entrada del historial en vez de apilarla.
  await page.getByRole("link", { name: "Listo" }).click();
  await expect(page).toHaveURL(url);
  await expect(page.getByTestId("buscador-coleccion")).toHaveCount(0);
  await expect(tarjetas).toHaveCount(3);
  await page.goBack();
  await expect(page).toHaveURL(/\/biblioteca$/);
});

test("una Colección ajena responde 404 y sin sesión invita a Entrar (#46)", async ({ page, browser }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const collection = await prisma.collection.create({ data: { userId: user.id, name: "Isekai" } });

  const anon = await browser.newContext();
  try {
    const response = await anon.request.get(`/biblioteca/colecciones/${collection.id}`, {
      maxRedirects: 0,
    });
    expect(response.status()).toBe(307);
    expect(response.headers().location).toContain("/entrar?next=");

    await verifiedUser(anon.request, {
      email: "bea@example.com",
      password: PASSWORD,
      username: "bea_lectora",
    });
    const ajena = await anon.newPage();
    const res = await ajena.goto(`/biblioteca/colecciones/${collection.id}`);
    expect(res?.status()).toBe(404);
  } finally {
    await anon.close();
  }
});

/** Crea una Colección con dos Series visibles y una retirada en el medio (#46). */
async function coleccionConHueco(userId: string) {
  const collection = await prisma.collection.create({ data: { userId, name: "Isekai" } });
  const visible = await seedSeries();
  const retirada = await seedSeries({
    slug: "retirada",
    title: "Retirada",
    titleNormalized: "retirada",
    deletedAt: new Date(),
  });
  const otra = await seedSeries({ slug: "otra-serie", title: "Otra Serie", titleNormalized: "otra serie" });
  await prisma.collectionSeries.createMany({
    data: [
      { collectionId: collection.id, seriesId: visible.id, position: 1 },
      { collectionId: collection.id, seriesId: retirada.id, position: 2 },
      { collectionId: collection.id, seriesId: otra.id, position: 3 },
    ],
  });
  return { collection, visible, retirada, otra };
}

test("la página muestra el hueco «Serie no disponible» en su posición y Quitar compacta (#46)", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const { collection, visible, retirada, otra } = await coleccionConHueco(user.id);
  await page.goto(`/biblioteca/colecciones/${collection.id}?editar`);

  // El hueco ocupa la posición 2, entre las dos visibles, y no ofrece título ni enlace.
  const filas = page.locator('[data-testid^="fila-"], [data-testid^="hueco-"]');
  await expect(filas).toHaveCount(3);
  await expect(filas.nth(0)).toHaveAttribute("data-testid", `fila-${visible.slug}`);
  await expect(filas.nth(1)).toHaveAttribute("data-testid", `hueco-${retirada.id}`);
  await expect(filas.nth(1)).toContainText("Serie no disponible");
  await expect(filas.nth(2)).toHaveAttribute("data-testid", `fila-${otra.slug}`);
  // El recuento separa las visibles del hueco.
  await expect(page.getByText("2 Series · +1 no disponible")).toBeVisible();

  // Quitar el hueco no pide confirmación y compacta a 1..N.
  await filas.nth(1).getByRole("button", { name: "Quitar" }).click();
  await expect(filas).toHaveCount(2);
  await expect
    .poll(async () =>
      (
        await prisma.collectionSeries.findMany({
          where: { collectionId: collection.id },
          orderBy: { position: "asc" },
          select: { seriesId: true, position: true },
        })
      ).map((row) => [row.seriesId, row.position]),
    )
    .toEqual([
      [visible.id, 1],
      [otra.id, 2],
    ]);
  // La Serie retirada sigue en la base: quitarla de la lista no la destruye.
  expect(await prisma.series.count({ where: { id: retirada.id } })).toBe(1);
});

/** Posiciones guardadas de la Colección, en orden. */
function posiciones(collectionId: string) {
  return prisma.collectionSeries
    .findMany({ where: { collectionId }, orderBy: { position: "asc" }, select: { seriesId: true, position: true } })
    .then((rows) => rows.map((row) => [row.seriesId, row.position]));
}

test("quitar ofrece Deshacer y la Serie vuelve a su posición exacta, también tras recargar (#49)", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const { collection, visible, retirada, otra } = await coleccionConHueco(user.id);
  await page.goto(`/biblioteca/colecciones/${collection.id}?editar`);
  const original = [`fila-${visible.slug}`, `hueco-${retirada.id}`, `fila-${otra.slug}`];

  // Quitar la primera: se va al instante y el aviso ofrece Deshacer.
  await page.getByTestId(`quitar-${visible.slug}`).click();
  const aviso = page.getByRole("alertdialog").filter({ hasText: `Quitada «${visible.title}»` });
  await expect(aviso).toBeVisible();
  await expect.poll(() => ordenVisible(page)).toEqual([`hueco-${retirada.id}`, `fila-${otra.slug}`]);
  await expect.poll(() => posiciones(collection.id)).toEqual([
    [retirada.id, 1],
    [otra.id, 2],
  ]);

  // Deshacer la devuelve al puesto 1, no al final.
  await aviso.getByRole("button", { name: "Deshacer" }).click();
  await expect.poll(() => ordenVisible(page)).toEqual(original);
  await expect.poll(() => posiciones(collection.id)).toEqual([
    [visible.id, 1],
    [retirada.id, 2],
    [otra.id, 3],
  ]);
  await page.reload();
  await expect.poll(() => ordenVisible(page)).toEqual(original);
});

test("si Deshacer falla, la página lo dice y la Serie sigue quitada (#49)", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const { collection, visible, retirada, otra } = await coleccionConHueco(user.id);
  await page.goto(`/biblioteca/colecciones/${collection.id}?editar`);
  // Solo falla volver a añadir; quitar sigue funcionando.
  await page.route(`**/api/collections/${collection.id}/series/*`, (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"fallo"}' })
      : route.continue(),
  );

  await page.getByTestId(`quitar-${visible.slug}`).click();
  await page
    .getByRole("alertdialog")
    .filter({ hasText: `Quitada «${visible.title}»` })
    .getByRole("button", { name: "Deshacer" })
    .click();
  await expect(page.getByText("No se pudo deshacer: la Serie sigue quitada")).toBeVisible();
  await expect.poll(() => posiciones(collection.id)).toEqual([
    [retirada.id, 1],
    [otra.id, 2],
  ]);
});

test("dos «Deshacer» seguidos devuelven las dos Series a su sitio aunque el refresh llegue tarde (#49)", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const { collection, visible, retirada, otra } = await coleccionConHueco(user.id);
  await page.goto(`/biblioteca/colecciones/${collection.id}?editar`);

  await page.getByTestId(`quitar-${visible.slug}`).click();
  await expect(page.getByTestId(`fila-${visible.slug}`)).toHaveCount(0);
  await expect(page.getByTestId(`quitar-${otra.slug}`)).toBeEnabled();
  await page.getByTestId(`quitar-${otra.slug}`).click();
  await expect(page.getByTestId(`fila-${otra.slug}`)).toHaveCount(0);
  await expect.poll(() => posiciones(collection.id)).toEqual([[retirada.id, 1]]);

  // El refresh tarda: la lista que tiene la página se queda vieja mientras se deshace.
  // El PATCH de orden reemplaza la lista entera; mandarla vieja borraría la otra Serie.
  await page.route(/_rsc=/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue().catch(() => {});
  });
  const botones = await page.getByRole("button", { name: "Deshacer" }).elementHandles();
  expect(botones).toHaveLength(2);
  for (const boton of botones) await boton.dispatchEvent("click");

  await expect.poll(() => posiciones(collection.id), { timeout: 15_000 }).toEqual([
    [visible.id, 1],
    [retirada.id, 2],
    [otra.id, 3],
  ]);
});

test("el buscador del Catálogo añade una Serie al final y no ofrece las que ya están (#46)", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const collection = await prisma.collection.create({ data: { userId: user.id, name: "Isekai" } });
  const dentro = await seedSeries();
  await prisma.collectionSeries.create({
    data: { collectionId: collection.id, seriesId: dentro.id, position: 1 },
  });
  const fuera = await seedSeries({
    slug: "academia-del-viento",
    title: "Academia del Viento",
    titleNormalized: "academia del viento",
  });

  await page.goto(`/biblioteca/colecciones/${collection.id}?editar`);
  await page.getByTestId("buscador-coleccion").fill("academia");
  const resultadoDentro = page.getByTestId(`resultado-${dentro.slug}`);
  const resultadoFuera = page.getByTestId(`resultado-${fuera.slug}`);
  await expect(resultadoDentro).toBeVisible();
  await expect(resultadoFuera).toBeVisible();
  // La que ya está no ofrece «Añadir».
  await expect(resultadoDentro.getByRole("button", { name: "Añadir" })).toHaveCount(0);
  await resultadoFuera.getByRole("button", { name: "Añadir" }).click();

  await expect(page.getByTestId(`fila-${fuera.slug}`)).toBeVisible();
  await expect
    .poll(() =>
      prisma.collectionSeries.findUnique({
        where: { collectionId_seriesId: { collectionId: collection.id, seriesId: fuera.id } },
        select: { position: true },
      }),
    )
    .toEqual({ position: 2 });
});

test("renombrar guarda con Enter, Escape revierte y un nombre repetido vuelve al guardado (#46)", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const collection = await prisma.collection.create({ data: { userId: user.id, name: "Isekai" } });
  await prisma.collection.create({ data: { userId: user.id, name: "Para un viernes" } });
  const url = `/biblioteca/colecciones/${collection.id}?editar`;
  await page.goto(url);
  const campo = page.getByTestId("nombre-coleccion-pagina");

  // Enter guarda.
  await campo.fill("Favoritas");
  await campo.press("Enter");
  await expect
    .poll(() => prisma.collection.findUniqueOrThrow({ where: { id: collection.id } }))
    .toMatchObject({ name: "Favoritas" });

  // Escape revierte lo escrito sin guardar.
  await campo.fill("Borrador");
  await campo.press("Escape");
  await expect(campo).toHaveValue("Favoritas");
  expect((await prisma.collection.findUniqueOrThrow({ where: { id: collection.id } })).name).toBe("Favoritas");

  // Nombre repetido: 409 bajo el campo y el nombre vuelve al guardado.
  await campo.fill("Para un viernes");
  await campo.press("Enter");
  await expect(page.getByText("Ya tienes una Colección con ese nombre")).toBeVisible();
  await expect(campo).toHaveValue("Favoritas");
  expect((await prisma.collection.findUniqueOrThrow({ where: { id: collection.id } })).name).toBe("Favoritas");
});

test("borrar la Colección pide confirmación con el recuento y vuelve a la Biblioteca (#46)", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const { collection, visible, otra } = await coleccionConHueco(user.id);
  await page.goto(`/biblioteca/colecciones/${collection.id}?editar`);

  await page.getByTestId("borrar-coleccion").click();
  const dialogo = page.getByRole("alertdialog");
  await expect(dialogo).toContainText("¿Borrar «Isekai»?");
  await expect(dialogo).toContainText("las Series siguen en el Catálogo");

  // Cancelar no borra nada.
  await dialogo.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialogo).toHaveCount(0);
  expect(await prisma.collection.count({ where: { id: collection.id } })).toBe(1);

  await page.getByTestId("borrar-coleccion").click();
  await page.getByTestId("confirmar-borrar").click();
  await expect(page).toHaveURL(/\/biblioteca$/);
  expect(await prisma.collection.count({ where: { id: collection.id } })).toBe(0);
  expect(await prisma.collectionSeries.count({ where: { collectionId: collection.id } })).toBe(0);
  // Las Series no se tocan.
  expect(await prisma.series.count({ where: { id: { in: [visible.id, otra.id] } } })).toBe(2);
});

test("PATCH con seriesIds deja las posiciones 1..N en el orden enviado (#47)", async ({ request }) => {
  await lectora(request);
  const series = [];
  for (const n of [1, 2, 3]) {
    series.push(
      await seedSeries({ slug: `serie-${n}`, title: `Serie ${n}`, titleNormalized: `serie ${n}` }),
    );
  }
  const { id } = await (await request.post("/api/collections", { data: { name: "Isekai" } })).json();
  for (const serie of series) {
    expect((await request.post(`/api/collections/${id}/series/${serie.id}`)).status()).toBe(204);
  }
  const addedAtAntes = new Map(
    (
      await prisma.collectionSeries.findMany({
        where: { collectionId: id },
        select: { seriesId: true, addedAt: true },
      })
    ).map((row) => [row.seriesId, row.addedAt.getTime()]),
  );

  const order = [series[2].id, series[0].id, series[1].id];
  const response = await request.patch(`/api/collections/${id}`, { data: { seriesIds: order } });
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ id, name: "Isekai" });
  expect(
    (
      await prisma.collectionSeries.findMany({
        where: { collectionId: id },
        orderBy: { position: "asc" },
        select: { seriesId: true, position: true },
      })
    ).map((row) => [row.seriesId, row.position]),
  ).toEqual([
    [order[0], 1],
    [order[1], 2],
    [order[2], 3],
  ]);

  // Reordenar mueve el puesto, no la fecha en que la Serie entró.
  const addedAtDespues = await prisma.collectionSeries.findMany({
    where: { collectionId: id },
    select: { seriesId: true, addedAt: true },
  });
  for (const row of addedAtDespues) {
    expect(row.addedAt.getTime()).toBe(addedAtAntes.get(row.seriesId));
  }

  // Omitir un id lo quita de la Colección y compacta a 1..N.
  expect(
    (await request.patch(`/api/collections/${id}`, { data: { seriesIds: [series[2].id, series[0].id] } })).status(),
  ).toBe(200);
  expect(
    (
      await prisma.collectionSeries.findMany({
        where: { collectionId: id },
        orderBy: { position: "asc" },
        select: { seriesId: true, position: true },
      })
    ).map((row) => [row.seriesId, row.position]),
  ).toEqual([
    [series[2].id, 1],
    [series[0].id, 2],
  ]);

  // Un id ajeno a la Colección se rechaza sin tocar el orden guardado.
  const ajena = await seedSeries({ slug: "ajena", title: "Ajena", titleNormalized: "ajena" });
  const rejected = await request.patch(`/api/collections/${id}`, {
    data: { seriesIds: [series[0].id, ajena.id] },
  });
  expect(rejected.status()).toBe(400);
  expect((await rejected.json()).error).toBeTruthy();
  expect(
    (
      await prisma.collectionSeries.findMany({
        where: { collectionId: id },
        orderBy: { position: "asc" },
        select: { seriesId: true, position: true },
      })
    ).map((row) => [row.seriesId, row.position]),
  ).toEqual([
    [series[2].id, 1],
    [series[0].id, 2],
  ]);
});

test("PATCH con seriesIds conserva la Serie retirada en el orden enviado (#47)", async ({ request }) => {
  const user = await lectora(request);
  const { collection, visible, retirada, otra } = await coleccionConHueco(user.id);

  // El hueco se arrastra como cualquier fila: su id va en la lista.
  const order = [retirada.id, otra.id, visible.id];
  const response = await request.patch(`/api/collections/${collection.id}`, {
    data: { seriesIds: order },
  });
  expect(response.status()).toBe(200);
  expect(
    (
      await prisma.collectionSeries.findMany({
        where: { collectionId: collection.id },
        orderBy: { position: "asc" },
        select: { seriesId: true, position: true },
      })
    ).map((row) => [row.seriesId, row.position]),
  ).toEqual([
    [retirada.id, 1],
    [otra.id, 2],
    [visible.id, 3],
  ]);
  // La Serie retirada sigue marcada, no resucita por reordenar.
  expect(
    (await prisma.series.findUniqueOrThrow({ where: { id: retirada.id } })).deletedAt,
  ).not.toBeNull();
});

/** Orden de las filas tal como se ven en la página. */
function ordenVisible(page: import("@playwright/test").Page) {
  return page
    .locator('[data-testid^="fila-"], [data-testid^="hueco-"]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-testid")));
}

test("reordenar con el teclado guarda el orden y sobrevive a recargar (#47)", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const { collection, visible, retirada, otra } = await coleccionConHueco(user.id);
  const url = `/biblioteca/colecciones/${collection.id}?editar`;
  await page.goto(url);

  // El hueco baja del puesto 2 al 3; las visibles suben una posición.
  const esperado = [`fila-${visible.slug}`, `fila-${otra.slug}`, `hueco-${retirada.id}`];
  expect(await ordenVisible(page)).toEqual([
    `fila-${visible.slug}`,
    `hueco-${retirada.id}`,
    `fila-${otra.slug}`,
  ]);

  // Espacio coge el hueco, flecha abajo lo mueve, Espacio lo suelta.
  // El KeyboardSensor engancha su listener de keydown en un setTimeout: sin
  // esa pausa la flecha llega antes y se pierde (medido con una sonda).
  // La región live es aria-atomic y solo refleja el último anuncio; esperar
  // texto intermedio es frágil. Se usa waitForTimeout como en la sonda que
  // validó el comportamiento real del sensor.
  const asa = page.getByTestId(`asa-${retirada.id}`);
  await asa.focus();
  await page.keyboard.press("Space");
  await page.waitForTimeout(300);
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(400);
  await page.keyboard.press("Space");

  await expect.poll(() => ordenVisible(page)).toEqual(esperado);
  await expect
    .poll(async () =>
      (
        await prisma.collectionSeries.findMany({
          where: { collectionId: collection.id },
          orderBy: { position: "asc" },
          select: { seriesId: true, position: true },
        })
      ).map((row) => [row.seriesId, row.position]),
    )
    .toEqual([
      [visible.id, 1],
      [otra.id, 2],
      [retirada.id, 3],
    ]);

  // El orden persiste al recargar y al reabrir la Colección.
  await page.reload();
  await expect.poll(() => ordenVisible(page)).toEqual(esperado);
  // Al reabrir, la vitrina enseña el mismo orden.
  await page.goto("/biblioteca");
  await page.getByTestId(`coleccion-${collection.id}`).click();
  await expect
    .poll(() =>
      page
        .locator('[data-testid^="tarjeta-"]')
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-testid"))),
    )
    .toEqual([`tarjeta-${visible.slug}`, `tarjeta-${otra.slug}`, `tarjeta-hueco-${retirada.id}`]);
});

/** Arrastra el asa de una fila hasta el centro de otra con el ratón. */
async function arrastrar(
  page: import("@playwright/test").Page,
  desde: import("@playwright/test").Locator,
  hasta: import("@playwright/test").Locator,
) {
  const origen = await desde.boundingBox();
  const destino = await hasta.boundingBox();
  if (!origen || !destino) throw new Error("sin caja para arrastrar");
  await page.mouse.move(origen.x + origen.width / 2, origen.y + origen.height / 2);
  await page.mouse.down();
  // El MouseSensor exige 5px de recorrido antes de activar el arrastre.
  await page.mouse.move(origen.x + origen.width / 2, origen.y + origen.height / 2 + 10);
  await page.mouse.move(destino.x + destino.width / 2, destino.y + destino.height / 2, { steps: 10 });
  await page.mouse.up();
}

test("reordenar con el ratón guarda el orden y sobrevive a recargar (#47)", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const { collection, visible, retirada, otra } = await coleccionConHueco(user.id);
  await page.goto(`/biblioteca/colecciones/${collection.id}?editar`);

  // La última visible sube al primer puesto arrastrando su asa.
  await arrastrar(page, page.getByTestId(`asa-${otra.slug}`), page.getByTestId(`fila-${visible.slug}`));
  const esperado = [`fila-${otra.slug}`, `fila-${visible.slug}`, `hueco-${retirada.id}`];
  await expect.poll(() => ordenVisible(page)).toEqual(esperado);
  await expect
    .poll(async () =>
      (
        await prisma.collectionSeries.findMany({
          where: { collectionId: collection.id },
          orderBy: { position: "asc" },
          select: { seriesId: true, position: true },
        })
      ).map((row) => [row.seriesId, row.position]),
    )
    .toEqual([
      [otra.id, 1],
      [visible.id, 2],
      [retirada.id, 3],
    ]);

  await page.reload();
  await expect.poll(() => ordenVisible(page)).toEqual(esperado);
});

test("un fallo al guardar el orden revierte la lista y muestra el aviso (#47)", async ({ page }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const { collection, visible, retirada, otra } = await coleccionConHueco(user.id);
  await page.goto(`/biblioteca/colecciones/${collection.id}?editar`);
  const original = [`fila-${visible.slug}`, `hueco-${retirada.id}`, `fila-${otra.slug}`];

  // Solo el PATCH de orden falla; el resto de la página sigue funcionando.
  await page.route(`**/api/collections/${collection.id}`, (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"fallo"}' })
      : route.continue(),
  );

  await arrastrar(page, page.getByTestId(`asa-${otra.slug}`), page.getByTestId(`fila-${visible.slug}`));

  // El aviso aparece y la lista vuelve a su orden anterior. Next también
  // monta un role=alert para anunciar rutas: se ancla por el texto del aviso.
  await expect(page.getByText("No se pudo guardar el orden")).toBeVisible();
  await expect.poll(() => ordenVisible(page)).toEqual(original);
  expect(
    (
      await prisma.collectionSeries.findMany({
        where: { collectionId: collection.id },
        orderBy: { position: "asc" },
        select: { seriesId: true, position: true },
      })
    ).map((row) => [row.seriesId, row.position]),
  ).toEqual([
    [visible.id, 1],
    [retirada.id, 2],
    [otra.id, 3],
  ]);
});

/** Colección con Progreso del dueño en la primera Serie visible (#48). */
async function coleccionConProgreso(userId: string) {
  const base = await coleccionConHueco(userId);
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  const chapter = await prisma.chapter.create({
    data: { seriesId: base.visible.id, sourceId: source.id, externalId: "capitulo-7", number: 7 },
  });
  await prisma.progress.create({
    data: { userId, seriesId: base.visible.id, chapterId: chapter.id, page: 3 },
  });
  return { ...base, chapter };
}

test("PATCH shared activa el enlace, lo rota al reactivar y lo revoca (#48)", async ({ request }) => {
  const user = await lectora(request);
  const collection = await prisma.collection.create({ data: { userId: user.id, name: "Isekai" } });
  const url = `/api/collections/${collection.id}`;

  // Privada por defecto.
  expect(collection.shareId).toBeNull();

  const activado = await request.patch(url, { data: { shared: true } });
  expect(activado.status()).toBe(200);
  const primero = (await activado.json()).shareId as string;
  expect(typeof primero).toBe("string");
  expect(primero.length).toBeGreaterThan(0);
  // Opaco: no derivado del id interno ni del nombre.
  expect(primero).not.toContain(collection.id);
  expect((await prisma.collection.findUniqueOrThrow({ where: { id: collection.id } })).shareId).toBe(primero);

  // Desactivar lo vacía y el enlace muere.
  const apagado = await request.patch(url, { data: { shared: false } });
  expect(apagado.status()).toBe(200);
  expect((await apagado.json()).shareId).toBeNull();
  expect((await request.get(`/compartida/${primero}`)).status()).toBe(404);

  // Reactivar da otro distinto: el enlace filtrado no resucita.
  const segundo = (await (await request.patch(url, { data: { shared: true } })).json()).shareId as string;
  expect(segundo).not.toBe(primero);
  expect((await request.get(`/compartida/${primero}`)).status()).toBe(404);
  expect((await request.get(`/compartida/${segundo}`)).status()).toBe(200);

  // `shared` no booleano → 400 sin tocar el enlace.
  expect((await request.patch(url, { data: { shared: "si" } })).status()).toBe(400);
  expect((await prisma.collection.findUniqueOrThrow({ where: { id: collection.id } })).shareId).toBe(segundo);
});

test("activar el enlace de una Colección ajena responde 404 y no la comparte (#48)", async ({ request, browser }) => {
  await lectora(request);
  const collection = await prisma.collection.create({
    data: { userId: (await prisma.user.findUniqueOrThrow({ where: { email: "ana@example.com" } })).id, name: "Isekai" },
  });
  const otra = await browser.newContext();
  try {
    await verifiedUser(otra.request, {
      email: "bea@example.com",
      password: PASSWORD,
      username: "bea_lectora",
    });
    const response = await otra.request.patch(`/api/collections/${collection.id}`, {
      data: { shared: true },
    });
    expect(response.status()).toBe(404);
    expect((await response.json()).error).toBeTruthy();
  } finally {
    await otra.close();
  }
  expect((await prisma.collection.findUniqueOrThrow({ where: { id: collection.id } })).shareId).toBeNull();
});

test("un shareId inexistente responde 404 (#48)", async ({ request }) => {
  expect((await request.get("/compartida/no-existe-este-enlace")).status()).toBe(404);
});

test("la vista pública es una vitrina numerada en el orden curado, con el Capítulo del dueño y sin huecos ni edición (#48, #49)", async ({ page, browser }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const { collection, visible, otra, chapter } = await coleccionConProgreso(user.id);
  const shareId = "enlace-publico-de-prueba";
  await prisma.collection.update({ where: { id: collection.id }, data: { shareId } });

  // Sin sesión: contexto limpio, sin cookie.
  const anon = await browser.newContext();
  try {
    const visitante = await anon.newPage();
    const response = await visitante.goto(`/compartida/${shareId}`);
    expect(response?.status()).toBe(200);

    await expect(visitante.getByRole("heading", { name: "Isekai", level: 1 })).toBeVisible();
    // Solo las visibles cuentan y se muestran, numeradas en el orden curado.
    await expect(visitante.getByText("2 Series · en este orden")).toBeVisible();
    const tarjetas = visitante.locator('[data-testid^="tarjeta-"]');
    expect(await tarjetas.evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-testid")))).toEqual([
      `tarjeta-${visible.slug}`,
      `tarjeta-${otra.slug}`,
    ]);
    await expect(tarjetas.nth(0)).toContainText("01 / 02");
    await expect(tarjetas.nth(1)).toContainText("02 / 02");
    await expect(visitante.getByText("Serie no disponible")).toHaveCount(0);

    // El «Capítulo N» del Progreso del dueño, sin Página ni porcentaje ni Leído.
    await expect(tarjetas.nth(0)).toContainText(`Capítulo ${chapter.number}`);
    await expect(visitante.getByText(/Página/)).toHaveCount(0);
    await expect(visitante.getByText(/%/)).toHaveCount(0);
    await expect(visitante.getByText("Leído", { exact: true })).toHaveCount(0);

    // Cada tarjeta es un enlace a su Serie que se anuncia con posición, título y Capítulo.
    await expect(
      visitante.getByRole("link", { name: `1 de 2: ${visible.title}, Capítulo ${chapter.number}` }),
    ).toHaveAttribute("href", `/series/${visible.slug}`);
    await expect(visitante.getByRole("link", { name: `2 de 2: ${otra.title}` })).toHaveAttribute(
      "href",
      `/series/${otra.slug}`,
    );

    // Ningún control de edición.
    for (const testid of ["quitar-", "borrar-coleccion", "buscador-coleccion", "interruptor-compartir", "asa-"]) {
      await expect(visitante.locator(`[data-testid^="${testid}"]`)).toHaveCount(0);
    }
    for (const name of ["Quitar", "Borrar", "Editar", "Compartir"]) {
      await expect(visitante.getByRole("button", { name })).toHaveCount(0);
    }

    // No identifica al dueño: ni @usuario ni nombre visible.
    await expect(visitante.locator("body")).not.toContainText("ana_lectora");

    // Barra normal de la app e invitación discreta al pie para quien aún no usa Suki.
    await expect(visitante.getByRole("link", { name: "Suki" })).toBeVisible();
    await expect(visitante.getByRole("link", { name: "Biblioteca" })).toBeVisible();
    await expect(visitante.getByText("Crea tus propias Colecciones en Suki")).toBeVisible();
    await expect(visitante.getByRole("link", { name: "Crear cuenta" })).toHaveAttribute("href", "/registro");
    await expect(visitante.getByRole("link", { name: "Explorar el Catálogo" })).toHaveAttribute("href", "/catalogo");

    // El Progreso del dueño cambia mientras lee: sin caché, la siguiente carga lo refleja.
    const siguiente = await prisma.chapter.create({
      data: { seriesId: visible.id, sourceId: chapter.sourceId, externalId: "capitulo-8", number: 8 },
    });
    await prisma.progress.update({
      where: { userId_seriesId: { userId: user.id, seriesId: visible.id } },
      data: { chapterId: siguiente.id, page: 1 },
    });
    await visitante.reload();
    await expect(tarjetas.nth(0)).toContainText("Capítulo 8");
  } finally {
    await anon.close();
  }

  // Con sesión, la invitación lleva a crear una Colección, no a registrarse otra vez.
  await page.goto(`/compartida/${shareId}`);
  await expect(page.getByRole("link", { name: "Crear una Colección" })).toHaveAttribute("href", "/biblioteca");
  await expect(page.getByRole("link", { name: "Crear cuenta" })).toHaveCount(0);
});

test("una Colección compartida vacía lo dice y mantiene la invitación (#49)", async ({ request, browser }) => {
  const user = await lectora(request);
  await prisma.collection.create({ data: { userId: user.id, name: "Isekai", shareId: "enlace-vacio" } });
  const anon = await browser.newContext();
  try {
    const visitante = await anon.newPage();
    expect((await visitante.goto("/compartida/enlace-vacio"))?.status()).toBe(200);
    await expect(visitante.getByText("Esta Colección aún no tiene Series.")).toBeVisible();
    await expect(visitante.getByRole("link", { name: "Crear cuenta" })).toBeVisible();
  } finally {
    await anon.close();
  }
});

test("la tira de miniaturas marca la Serie a la vista y salta a otra en el móvil (#49)", async ({ request, browser }) => {
  const user = await lectora(request);
  const { collection, visible, otra } = await coleccionConHueco(user.id);
  await prisma.collection.update({ where: { id: collection.id }, data: { shareId: "enlace-tira" } });

  const anon = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    const visitante = await anon.newPage();
    await visitante.goto("/compartida/enlace-tira");
    const tira = visitante.getByRole("navigation", { name: "Índice de la Colección" });
    const miniaturas = tira.getByRole("link");
    // Una miniatura por Serie visible: el hueco tampoco aparece en el índice.
    await expect(miniaturas).toHaveCount(2);
    await expect(miniaturas.nth(0)).toHaveAccessibleName(`Ir a 1: ${visible.title}`);
    // Una Serie por pantalla: solo la primera está a la vista; la segunda asoma.
    await expect(miniaturas.nth(0)).toHaveAttribute("aria-current", "true");
    await expect(miniaturas.nth(1)).not.toHaveAttribute("aria-current", "true");
    // El aviso de deslizar solo en la primera tarjeta, en pantallas táctiles.
    await expect(visitante.getByTestId(`tarjeta-${visible.slug}`).getByText("Desliza")).toBeVisible();

    await miniaturas.nth(1).click();
    await expect(miniaturas.nth(1)).toHaveAttribute("aria-current", "true");
    await expect(miniaturas.nth(0)).not.toHaveAttribute("aria-current", "true");
    await expect(visitante.getByRole("link", { name: `2 de 2: ${otra.title}` })).toBeInViewport();
  } finally {
    await anon.close();
  }
});

test("la vista previa del enlace declara la portada de la primera Serie visible y no nombra al dueño (#49)", async ({ request, browser }) => {
  const user = await lectora(request);
  const collection = await prisma.collection.create({
    data: { userId: user.id, name: "Isekai", shareId: "enlace-con-portada" },
  });
  const retirada = await seedSeries({
    slug: "retirada",
    title: "Retirada",
    titleNormalized: "retirada",
    coverSourceUrl: "https://cdn.example/retirada.jpg",
    deletedAt: new Date(),
  });
  const primera = await seedSeries({ coverSourceUrl: "https://cdn.example/primera.jpg" });
  const segunda = await seedSeries({
    slug: "otra-serie",
    title: "Otra Serie",
    titleNormalized: "otra serie",
    coverSourceUrl: "https://cdn.example/segunda.jpg",
  });
  await prisma.collectionSeries.createMany({
    data: [
      { collectionId: collection.id, seriesId: retirada.id, position: 1 },
      { collectionId: collection.id, seriesId: primera.id, position: 2 },
      { collectionId: collection.id, seriesId: segunda.id, position: 3 },
    ],
  });

  // Como lo pide el rastreador de una app de mensajería: sin sesión.
  const anon = await browser.newContext();
  try {
    const response = await anon.request.get("/compartida/enlace-con-portada", {
      headers: { "User-Agent": "WhatsApp/2.24.1 A" },
    });
    expect(response.status()).toBe(200);
    const html = await response.text();
    const meta = (property: string) =>
      html.match(new RegExp(`<meta property="${property}" content="([^"]*)"`))?.[1];
    // La portada de la retirada no cuenta: la primera visible es la segunda en el orden.
    // URL absoluta y propia (#61): el origen base del arnés más la ruta del proxy.
    expect(meta("og:image")).toBe("http://127.0.0.1:3100/api/covers/academia-de-la-ascension");
    expect(html).not.toContain("cdn.example");
    expect(meta("og:title")).toBe("Isekai");
    expect(meta("og:description")).toBe("2 Series en Suki");
    expect(html).not.toContain("ana_lectora");
    expect(html).not.toContain("ana@example.com");

    // Si la primera visible no tiene portada, no hay imagen: no se toma la de la siguiente.
    await prisma.series.update({ where: { id: primera.id }, data: { coverSourceUrl: null } });
    const sinPortada = await (await anon.request.get("/compartida/enlace-con-portada")).text();
    expect(sinPortada).not.toContain('property="og:image"');
  } finally {
    await anon.close();
  }
});

test("el interruptor comparte, muestra la URL copiable y al desactivar mata el enlace (#48)", async ({ page, browser }) => {
  const user = await lectoraEnNavegador(page, page.request);
  const { collection, visible } = await coleccionConProgreso(user.id);
  await page.goto(`/biblioteca/colecciones/${collection.id}`);
  // El interruptor vive en el panel «Compartir» de la barra del dueño (#49).
  await page.getByRole("button", { name: "Compartir" }).click();
  await expect(page.getByRole("dialog")).toContainText("Solo tú la ves");

  const interruptor = page.getByRole("switch", { name: "Compartir con enlace" });
  // El input real del Switch está recortado (13 px, clip: inset(50%)): Playwright
  // no lo clica por actionability. La pista visible sí recibe el clic y dispara
  // onChange, igual que en tests/follow.spec.ts.
  const pista = page.locator(".switch__control");
  await expect(interruptor).not.toBeChecked();
  await expect(page.getByTestId("enlace-compartido")).toHaveCount(0);

  await pista.click();
  const campo = page.getByTestId("enlace-compartido");
  await expect(campo).toBeVisible();
  const url = await campo.inputValue();
  const shareId = (await prisma.collection.findUniqueOrThrow({ where: { id: collection.id } })).shareId;
  expect(shareId).toBeTruthy();
  expect(url).toBe(`http://127.0.0.1:3100/compartida/${shareId}`);
  // Solo lectura: el Usuario no edita el enlace a mano.
  await expect(campo).toHaveAttribute("readonly", "");

  // Copiar deja la URL en el portapapeles y confirma en el botón.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByTestId("copiar-enlace").click();
  await expect(page.getByTestId("copiar-enlace")).toHaveAccessibleName("Copiado");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
  // «Copiado» dura unos segundos y vuelve a «Copiar».
  await expect(page.getByTestId("copiar-enlace")).toHaveAccessibleName("Copiar");

  // El enlace abre sin sesión y muestra la Serie con su Capítulo.
  const anon = await browser.newContext();
  try {
    const visitante = await anon.newPage();
    expect((await visitante.goto(`/compartida/${shareId}`))?.status()).toBe(200);
    await expect(visitante.getByTestId(`tarjeta-${visible.slug}`)).toContainText("Capítulo 7");
  } finally {
    await anon.close();
  }

  // Desactivar: el campo desaparece y el enlace responde 404.
  await pista.click();
  await expect(page.getByTestId("enlace-compartido")).toHaveCount(0);
  await expect
    .poll(async () => (await prisma.collection.findUniqueOrThrow({ where: { id: collection.id } })).shareId)
    .toBeNull();
  expect((await page.request.get(`/compartida/${shareId}`)).status()).toBe(404);

  // Reactivar da una URL nueva, nunca la anterior.
  await pista.click();
  await expect(page.getByTestId("enlace-compartido")).toBeVisible();
  expect(await page.getByTestId("enlace-compartido").inputValue()).not.toBe(url);
});

test("Biblioteca, vitrina, editor y vista compartida no contienen el host de origen y una Serie retirada o sin portada no los rompe (#62)", async ({ request }) => {
  const user = await lectora(request);
  const collection = await prisma.collection.create({
    data: { userId: user.id, name: "Isekai", shareId: "enlace-contrato-62" },
  });
  const conPortada = await seedSeries({
    slug: "con-portada",
    title: "Con Portada",
    titleNormalized: "con portada",
    coverSourceUrl: "https://cdn.example/con-portada.jpg",
  });
  const retirada = await seedSeries({
    slug: "retirada-62",
    title: "Retirada 62",
    titleNormalized: "retirada 62",
    coverSourceUrl: "https://cdn.example/retirada-62.jpg",
    deletedAt: new Date(),
  });
  const sinPortada = await seedSeries({
    slug: "sin-portada",
    title: "Sin Portada",
    titleNormalized: "sin portada",
  });
  await prisma.collectionSeries.createMany({
    data: [
      { collectionId: collection.id, seriesId: conPortada.id, position: 1 },
      { collectionId: collection.id, seriesId: retirada.id, position: 2 },
      { collectionId: collection.id, seriesId: sinPortada.id, position: 3 },
    ],
  });

  for (const path of [
    "/biblioteca",
    `/biblioteca/colecciones/${collection.id}`,
    "/compartida/enlace-contrato-62",
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const html = await response.text();
    expect(html, path).not.toContain("cdn.example");
    expect(html, path).toContain("/api/covers/con-portada");
    expect(html, path).not.toContain("/api/covers/retirada-62");
    expect(html, path).not.toContain("/api/covers/sin-portada");
  }
});
