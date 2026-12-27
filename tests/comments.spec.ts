import type { APIRequestContext, Locator, Page } from "@playwright/test";

import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { ORIGIN, verifiedUser } from "./support/auth";
import { seedSeries } from "./support/seed";

const ANA = { email: "ana@example.com", password: "contrasena-larga-123", username: "ana_lectora", name: "Ana Privada" };

test("el Hilo de una Serie se lee sin sesión y publicar la exige (#70)", async ({ request, playwright, baseURL }) => {
  const serie = await seedSeries();
  const url = `/api/series/${serie.id}/comments`;
  const anon = await playwright.request.newContext({ baseURL });
  try {
    const empty = await anon.get(url);
    expect(empty.status()).toBe(200);
    expect(await empty.json()).toEqual({ items: [], nextCursor: null });
    expect((await anon.post(url, { data: { body: "hola" } })).status()).toBe(401);

    await verifiedUser(request, ANA);
    const created = await request.post(url, { data: { body: "  Gran Serie  " } });
    expect(created.status()).toBe(201);

    const { items } = await (await anon.get(url)).json();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ body: "Gran Serie", parentId: null, status: "VISIBLE" });
    // Solo `@username` y avatar: ni `name` ni email.
    expect(items[0].author).toEqual({ username: "ana_lectora", image: null, isModerator: false });
  } finally {
    await anon.dispose();
  }
});

async function serieConCapitulo() {
  const serie = await seedSeries();
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  const chapter = await prisma.chapter.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "capitulo-1", number: 1 },
  });
  return { serie, chapter };
}

test("los Hilos de Serie y de Capítulo son independientes (#70)", async ({ request }) => {
  const { serie, chapter } = await serieConCapitulo();
  const serieUrl = `/api/series/${serie.id}/comments`;
  const chapterUrl = `/api/chapters/${chapter.id}/comments`;
  await verifiedUser(request, ANA);

  expect((await request.post(serieUrl, { data: { body: "de la Serie" } })).status()).toBe(201);
  // Fuera de la ventana del límite de frecuencia (#72).
  await prisma.comment.updateMany({ data: { createdAt: new Date("2026-01-01") } });
  expect((await request.post(chapterUrl, { data: { body: "del Capítulo" } })).status()).toBe(201);

  const bodies = async (url: string) =>
    (await (await request.get(url)).json()).items.map((item: { body: string }) => item.body);
  expect(await bodies(serieUrl)).toEqual(["de la Serie"]);
  expect(await bodies(chapterUrl)).toEqual(["del Capítulo"]);

  expect((await request.get("/api/chapters/no-existe/comments")).status()).toBe(404);
  expect((await request.post("/api/series/no-existe/comments", { data: { body: "x" } })).status()).toBe(404);
});

test("publicar valida el texto y exige @username (#70)", async ({ request }) => {
  const serie = await seedSeries();
  const url = `/api/series/${serie.id}/comments`;
  await verifiedUser(request, ANA);

  for (const [body, error] of [["   \n ", "EMPTY_BODY"], ["a".repeat(2001), "BODY_TOO_LONG"]]) {
    const response = await request.post(url, { data: { body } });
    expect(response.status()).toBe(400);
    expect(await response.json()).toEqual({ error });
  }

  // Como una cuenta de OAuth antes de elegirlo.
  await prisma.user.update({ where: { email: ANA.email }, data: { username: null } });
  const response = await request.post(url, { data: { body: "hola" } });
  expect(response.status()).toBe(409);
  expect(await response.json()).toEqual({ error: "USERNAME_REQUIRED" });
  expect(await prisma.comment.count()).toBe(0);
});

test("Recientes y Mejores paginan por cursor y rechazan una huella ajena (#70)", async ({ request }) => {
  const { serie, chapter } = await serieConCapitulo();
  const url = `/api/series/${serie.id}/comments`;
  // Las Reacciones llegan con #74: aquí se siembran los conteos.
  await prisma.comment.createMany({
    data: [
      { seriesId: serie.id, body: "uno", likeCount: 5, createdAt: new Date("2026-01-01") },
      { seriesId: serie.id, body: "dos", likeCount: 0, createdAt: new Date("2026-01-02") },
      { seriesId: serie.id, body: "tres", likeCount: 5, createdAt: new Date("2026-01-03") },
    ],
  });

  const walk = async (sort: string) => {
    const bodies: string[] = [];
    let cursor: string | null = null;
    do {
      const response = await request.get(url, {
        params: { sort, limit: 2, ...(cursor ? { cursor } : {}) },
      });
      expect(response.status()).toBe(200);
      const page: { items: { body: string }[]; nextCursor: string | null } = await response.json();
      bodies.push(...page.items.map((item) => item.body));
      cursor = page.nextCursor;
    } while (cursor);
    return bodies;
  };
  expect(await walk("new")).toEqual(["tres", "dos", "uno"]);
  expect(await walk("best")).toEqual(["tres", "uno", "dos"]);

  const { nextCursor } = await (await request.get(url, { params: { limit: 2 } })).json();
  const ajenas = [
    request.get(url, { params: { sort: "best", cursor: nextCursor } }),
    request.get(`/api/chapters/${chapter.id}/comments`, { params: { cursor: nextCursor } }),
    request.get(url, { params: { cursor: "basura" } }),
    request.get(url, { params: { sort: "otro" } }),
    request.get(url, { params: { limit: 51 } }),
  ];
  for (const response of await Promise.all(ajenas)) expect(response.status()).toBe(400);
});

/** Elige una acción del menú «⋯» de un Comentario. */
async function accion(page: Page, comentario: Locator, name: string) {
  await comentario.getByRole("button", { name: /^Más acciones/ }).click();
  await page.getByRole("menuitem", { name }).click();
}

test("en la página de la Serie se publica, el spoiler se revela y el HTML es texto (#70)", async ({ page }) => {
  const serie = await seedSeries();
  await page.goto(`/series/${serie.slug}#comentarios`);
  const hilo = page.getByRole("region", { name: "Comentarios" });
  await expect(hilo.getByText("Aún no hay Comentarios")).toBeVisible();
  // La caja sin sesión lleva a Entrar y vuelve a este Hilo.
  await expect(hilo.getByRole("link", { name: "Entrar" })).toHaveAttribute("href", `/entrar?next=${encodeURIComponent(`/series/${serie.slug}#comentarios`)}`);

  await verifiedUser(page.request, ANA);
  await page.reload();
  const texto = hilo.getByRole("textbox", { name: "Tu Comentario" });
  await texto.fill("<script>alert(1)</script> ");
  await hilo.getByRole("button", { name: "Spoiler", exact: true }).click();
  await page.keyboard.type("muere al final");
  await hilo.getByRole("button", { name: "Publicar" }).click();

  await expect(hilo.getByRole("article")).toContainText("<script>alert(1)</script>");
  await expect(hilo.getByRole("article")).toContainText("@ana_lectora");
  await expect(texto).toHaveText("");
  await expect(hilo.getByRole("article")).not.toContainText("muere al final");
  await hilo.getByRole("button", { name: "Mostrar spoiler" }).click();
  await expect(hilo.getByRole("article")).toContainText("muere al final");
});

/** Lo mínimo para que el lector abra el Capítulo en vez de su error. */
async function serieLegible() {
  const { serie, chapter } = await serieConCapitulo();
  // Sin vínculo con la Fuente el manifiesto da 404.
  const source = await prisma.source.findUniqueOrThrow({ where: { slug: "fake" } });
  await prisma.seriesSource.create({ data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" } });
  // Y sin ninguna Página persistida, 502: la Fuente falsa arranca vacía. La imagen no tiene que cargar.
  await prisma.page.create({ data: { chapterId: chapter.id, position: 0, sourceUrl: "http://127.0.0.1:9/0.png" } });
  return { serie, chapter };
}

test("al final del lector se lee el Hilo del Capítulo, no el de la Serie (#70)", async ({ page }) => {
  const { serie, chapter } = await serieLegible();
  await prisma.comment.createMany({
    data: [
      { seriesId: serie.id, body: "de la Serie" },
      { seriesId: serie.id, chapterId: chapter.id, body: "del Capítulo" },
    ],
  });

  await page.goto(`/series/${serie.slug}/capitulo/capitulo-1`);
  const hilo = page.getByRole("region", { name: "Comentarios" });
  await expect(hilo.getByRole("article")).toHaveCount(1);
  await expect(hilo.getByRole("article")).toContainText("del Capítulo");
  await expect(hilo.getByRole("article")).toContainText("Usuario eliminado");
});

/** Como una cuenta de OAuth antes de elegirlo. */
async function sinUsername(request: APIRequestContext) {
  await verifiedUser(request, ANA);
  await prisma.user.update({ where: { email: ANA.email }, data: { username: null } });
}

test("sin @username: se consulta la disponibilidad, se elige una vez y se publica (#71)", async ({ request }) => {
  const serie = await seedSeries();
  const url = `/api/series/${serie.id}/comments`;
  await prisma.user.create({ data: { id: "bea", name: "Bea", email: "bea@example.com", username: "bea_lectora" } });
  await sinUsername(request);
  const disponible = (username: string) =>
    request.post("/api/auth/is-username-available", { data: { username }, headers: ORIGIN });
  const elegir = (username: string) => request.post("/api/auth/update-user", { data: { username }, headers: ORIGIN });

  expect(await (await disponible("BEA_lectora")).json()).toEqual({ available: false });
  expect(await (await disponible("ana_nueva")).json()).toEqual({ available: true });
  for (const invalido of ["ab", "1ana", "admin"]) expect((await disponible(invalido)).status()).toBe(422);

  expect((await elegir("bea_lectora")).ok()).toBe(false);
  expect((await elegir("ana_nueva")).status()).toBe(200);
  expect((await request.post(url, { data: { body: "hola" } })).status()).toBe(201);

  const cambio = await elegir("otro_nombre");
  expect(cambio.ok()).toBe(false);
  expect((await cambio.json()).code).toBe("USERNAME_IS_IMMUTABLE");
});

for (const hilo_de of ["la Serie", "el Capítulo"]) {
  test(`en el Hilo de ${hilo_de}, comentar sin @username abre el diálogo y después se publica (#71)`, async ({ page }) => {
    const { serie } = await serieLegible();
    await prisma.user.create({ data: { id: "bea", name: "Bea", email: "bea@example.com", username: "bea_lectora" } });
    await sinUsername(page.request);
    await page.goto(hilo_de === "la Serie" ? `/series/${serie.slug}#comentarios` : `/series/${serie.slug}/capitulo/capitulo-1`);

    const hilo = page.getByRole("region", { name: "Comentarios" });
    const texto = hilo.getByRole("textbox", { name: "Tu Comentario" });
    await texto.fill("mi primer comentario");
    await hilo.getByRole("button", { name: "Publicar" }).click();

    const dialogo = page.getByRole("dialog", { name: "Elige tu @username" });
    const campo = dialogo.getByRole("textbox", { name: "Nombre de usuario" });
    const guardar = dialogo.getByRole("button", { name: "Guardar" });

    await campo.fill("bea_lectora");
    await expect(dialogo.getByText("Ese nombre de usuario ya está en uso.")).toBeVisible();
    await expect(guardar).toBeDisabled();
    await campo.fill("admin");
    await expect(dialogo.getByText("Nombre de usuario no válido")).toBeVisible();
    await expect(guardar).toBeDisabled();
    await campo.fill("ana_nueva");
    await expect(dialogo.getByText("@ana_nueva está disponible.")).toBeVisible();
    await guardar.click();

    await expect(dialogo).toBeHidden();
    // El borrador sigue ahí: solo falta publicar.
    await expect(texto).toHaveText("mi primer comentario");
    await hilo.getByRole("button", { name: "Publicar" }).click();
    await expect(hilo.getByRole("article")).toContainText("@ana_nueva");
  });
}

/** Comentarios ya publicados por Ana, cada uno hace `ago` segundos. */
async function yaPublicados(seriesId: string, ago: number[]) {
  const { id: authorId } = await prisma.user.findUniqueOrThrow({ where: { email: ANA.email } });
  await prisma.comment.createMany({
    data: ago.map((s) => ({ seriesId, authorId, body: "antes", createdAt: new Date(Date.now() - s * 1000) })),
  });
}

// Cada caso llena una sola ventana; `libre` es cuánto falta para que salga de ella el más viejo.
const repetir = (n: number, desde: number, paso: number) => Array.from({ length: n }, (_, i) => desde - i * paso);
const LIMITES = [
  { cuenta: "estándar", nueva: false, ventana: "10 s", ago: [4], libre: 6 },
  { cuenta: "estándar", nueva: false, ventana: "hora", ago: repetir(20, 3000, 100), libre: 600 },
  { cuenta: "estándar", nueva: false, ventana: "día", ago: repetir(100, 80000, 700), libre: 6400 },
  { cuenta: "nueva", nueva: true, ventana: "60 s", ago: [30], libre: 30 },
  { cuenta: "nueva", nueva: true, ventana: "hora", ago: repetir(5, 3000, 100), libre: 600 },
  { cuenta: "nueva", nueva: true, ventana: "día", ago: repetir(20, 80000, 700), libre: 6400 },
];

for (const { cuenta, nueva, ventana, ago, libre } of LIMITES) {
  test(`cuenta ${cuenta}: pasar el límite de ${ventana} devuelve 429 con Retry-After (#72)`, async ({ request }) => {
    const serie = await seedSeries();
    const url = `/api/series/${serie.id}/comments`;
    await verifiedUser(request, ANA);
    if (!nueva) {
      await prisma.user.update({ where: { email: ANA.email }, data: { createdAt: new Date("2026-01-01") } });
    }
    await yaPublicados(serie.id, ago);

    const response = await request.post(url, { data: { body: "otro" } });
    expect(response.status()).toBe(429);
    expect(await response.json()).toEqual({ error: "RATE_LIMITED" });
    const espera = Number(response.headers()["retry-after"]);
    expect(espera).toBeGreaterThan(libre - 5);
    expect(espera).toBeLessThanOrEqual(libre);
    expect(await prisma.comment.count()).toBe(ago.length);
  });
}

test("en la página de la Serie el autor elimina su Comentario tras confirmar (#72)", async ({ page }) => {
  const serie = await seedSeries();
  await page.goto(`/series/${serie.slug}#comentarios`);
  await verifiedUser(page.request, ANA);
  await page.reload();
  const hilo = page.getByRole("region", { name: "Comentarios" });
  await hilo.getByRole("textbox", { name: "Tu Comentario" }).fill("me arrepiento");
  await hilo.getByRole("button", { name: "Publicar" }).click();
  await expect(hilo.getByRole("article")).toContainText("me arrepiento");

  await accion(page, hilo.getByRole("article"), "Eliminar");
  const dialogo = page.getByRole("alertdialog", { name: "¿Eliminar tu Comentario?" });
  await dialogo.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialogo).toBeHidden();
  await expect(hilo.getByRole("article")).toContainText("me arrepiento");

  await accion(page, hilo.getByRole("article"), "Eliminar");
  await dialogo.getByRole("button", { name: "Eliminar" }).click();
  await expect(hilo.getByRole("article")).toHaveCount(0);
  await expect(hilo.getByText("Aún no hay Comentarios")).toBeVisible();
  expect((await prisma.comment.findFirstOrThrow()).body).toBe("");
});

test("eliminar un Comentario no devuelve cupo del límite (#72)", async ({ request }) => {
  const serie = await seedSeries();
  const url = `/api/series/${serie.id}/comments`;
  await verifiedUser(request, ANA);
  const { id } = await (await request.post(url, { data: { body: "uno" } })).json();
  expect((await request.delete(`/api/comments/${id}`)).status()).toBe(204);
  expect((await request.post(url, { data: { body: "dos" } })).status()).toBe(429);
});

test("dos envíos a la vez no se saltan el límite (#72)", async ({ request }) => {
  const serie = await seedSeries();
  const url = `/api/series/${serie.id}/comments`;
  await verifiedUser(request, ANA);

  const responses = await Promise.all([1, 2, 3, 4].map(() => request.post(url, { data: { body: "a la vez" } })));
  expect(responses.map((r) => r.status()).sort()).toEqual([201, 429, 429, 429]);
});

test("solo el autor elimina su Comentario y el cuerpo queda vacío (#72)", async ({ request, playwright, baseURL }) => {
  const serie = await seedSeries();
  const url = `/api/series/${serie.id}/comments`;
  await verifiedUser(request, ANA);
  const { id } = await (await request.post(url, { data: { body: "me arrepiento" } })).json();
  // Las Respuestas llegan con #73: se siembra una para que quede la lápida.
  await prisma.comment.create({ data: { seriesId: serie.id, parentId: id, body: "respuesta" } });

  const anon = await playwright.request.newContext({ baseURL });
  const bea = await playwright.request.newContext({ baseURL });
  try {
    await verifiedUser(bea, { ...ANA, email: "bea@example.com", username: "bea_lectora" });
    const reporter = await prisma.user.findUniqueOrThrow({ where: { email: "bea@example.com" } });
    await prisma.commentReport.create({ data: { commentId: id, reporterId: reporter.id, reason: "SPAM" } });
    expect((await anon.delete(`/api/comments/${id}`)).status()).toBe(401);
    const ajeno = await bea.delete(`/api/comments/${id}`);
    expect(ajeno.status()).toBe(403);
    expect(await ajeno.json()).toEqual({ error: "FORBIDDEN" });

    expect((await request.delete(`/api/comments/${id}`)).status()).toBe(204);
    expect((await request.delete(`/api/comments/${id}`)).status()).toBe(204);
    expect((await request.delete("/api/comments/no-existe")).status()).toBe(404);

    const { items } = await (await anon.get(url)).json();
    expect(items[0]).toMatchObject({ id, status: "DELETED", body: "" });
    // La API ya oculta el cuerpo de lo eliminado: que se haya borrado solo se ve en la base.
    const row = await prisma.comment.findUniqueOrThrow({ where: { id } });
    expect(row.body).toBe("");
    expect(row.deletedById).toBe(row.authorId);
    // Sus Reportes abiertos quedan resueltos; sin Moderador, `resolvedById` es NULL.
    expect(await prisma.commentReport.findFirstOrThrow({ where: { commentId: id } })).toMatchObject({
      status: "RESOLVED",
      resolvedById: null,
    });
  } finally {
    await anon.dispose();
    await bea.dispose();
  }
});

test("las Respuestas de un Comentario salen de más vieja a más nueva, de 10 en 10 (#73)", async ({ request }) => {
  const serie = await seedSeries();
  const padre = await prisma.comment.create({ data: { seriesId: serie.id, body: "padre" } });
  await prisma.comment.createMany({
    data: Array.from({ length: 12 }, (_, i) => ({
      seriesId: serie.id,
      parentId: padre.id,
      body: `r${String(i + 1).padStart(2, "0")}`,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
    })),
  });
  const url = `/api/comments/${padre.id}/replies`;

  const first = await request.get(url);
  expect(first.status()).toBe(200);
  const page1: { items: { body: string; parentId: string }[]; nextCursor: string | null } = await first.json();
  expect(page1.items.map((n) => n.body)).toEqual(Array.from({ length: 10 }, (_, i) => `r${String(i + 1).padStart(2, "0")}`));
  expect(page1.items[0].parentId).toBe(padre.id);
  expect(page1.nextCursor).not.toBeNull();

  const page2 = await (await request.get(url, { params: { cursor: page1.nextCursor! } })).json();
  expect(page2.items.map((n: { body: string }) => n.body)).toEqual(["r11", "r12"]);
  expect(page2.nextCursor).toBeNull();

  expect((await request.get("/api/comments/no-existe/replies")).status()).toBe(404);
  expect((await request.get(url, { params: { cursor: "basura" } })).status()).toBe(400);
});

test("responder hereda el Hilo y el primer nivel trae las 2 Respuestas más viejas de vista previa (#73)", async ({ request }) => {
  const { serie, chapter } = await serieConCapitulo();
  const padre = await prisma.comment.create({
    data: { seriesId: serie.id, chapterId: chapter.id, body: "padre", createdAt: new Date("2026-01-01") },
  });
  await prisma.comment.createMany({
    data: [1, 2, 3].map((n) => ({
      seriesId: serie.id,
      chapterId: chapter.id,
      parentId: padre.id,
      body: `r${n}`,
      createdAt: new Date(Date.UTC(2026, 0, 2, 0, n)),
    })),
  });
  await verifiedUser(request, ANA);

  const created = await request.post(`/api/comments/${padre.id}/replies`, { data: { body: "  r4  " } });
  expect(created.status()).toBe(201);
  expect(await created.json()).toMatchObject({ body: "r4", parentId: padre.id, status: "VISIBLE" });
  const row = await prisma.comment.findFirstOrThrow({ where: { body: "r4" } });
  expect(row).toMatchObject({ seriesId: serie.id, chapterId: chapter.id, parentId: padre.id });

  const { items } = await (await request.get(`/api/chapters/${chapter.id}/comments`)).json();
  expect(items).toHaveLength(1);
  expect(items[0].replyCount).toBe(4);
  expect(items[0].replies.map((n: { body: string }) => n.body)).toEqual(["r1", "r2"]);
  expect(items[0].replies[0]).toMatchObject({ parentId: padre.id, replies: [] });

  // Un padre oculto o eliminado, o inexistente, no admite Respuestas.
  const oculto = await prisma.comment.create({ data: { seriesId: serie.id, body: "oculto", status: "HIDDEN" } });
  const eliminado = await prisma.comment.create({ data: { seriesId: serie.id, body: "", status: "DELETED" } });
  for (const id of [oculto.id, eliminado.id, "no-existe"]) {
    expect((await request.post(`/api/comments/${id}/replies`, { data: { body: "x" } })).status()).toBe(404);
  }
});

test("una Respuesta cuelga de otra a cualquier profundidad y un ancestro oculto esconde la rama (#73)", async ({ request, playwright, baseURL }) => {
  const serie = await seedSeries();
  const a = await prisma.comment.create({ data: { seriesId: serie.id, body: "a" } });
  const b = await prisma.comment.create({ data: { seriesId: serie.id, parentId: a.id, body: "b" } });
  await verifiedUser(request, ANA);

  // Respuesta a una Respuesta: hereda el Hilo del padre.
  const created = await request.post(`/api/comments/${b.id}/replies`, { data: { body: "c" } });
  expect(created.status()).toBe(201);
  const c = await created.json();
  expect(c.parentId).toBe(b.id);

  const anon = await playwright.request.newContext({ baseURL });
  try {
    expect((await anon.get(`/api/comments/${b.id}/replies`)).status()).toBe(200);
    // Ocultar el abuelo esconde toda su rama al público.
    await prisma.comment.update({ where: { id: a.id }, data: { status: "HIDDEN" } });
    expect((await anon.get(`/api/comments/${b.id}/replies`)).status()).toBe(404);
    expect((await anon.get(`/api/comments/${a.id}/replies`)).status()).toBe(404);
    expect((await request.post(`/api/comments/${b.id}/replies`, { data: { body: "d" } })).status()).toBe(404);
  } finally {
    await anon.dispose();
  }

  // Un ancestro eliminado se queda como lápida y no cierra la rama.
  await prisma.comment.update({ where: { id: a.id }, data: { status: "DELETED", body: "" } });
  await prisma.comment.deleteMany({ where: { id: c.id } });
  await prisma.comment.updateMany({ data: { createdAt: new Date("2026-01-01") } });
  expect((await request.get(`/api/comments/${b.id}/replies`)).status()).toBe(200);
  expect((await request.post(`/api/comments/${b.id}/replies`, { data: { body: "e" } })).status()).toBe(201);
});

test("una cadena de eliminados no deja huérfana la Respuesta visible, y lo oculto sigue oculto (#73, #80)", async ({ request, playwright, baseURL }) => {
  const serie = await seedSeries();
  const url = `/api/series/${serie.id}/comments`;
  const add = (body: string, parentId?: string, status: "VISIBLE" | "DELETED" | "HIDDEN" = "VISIBLE") =>
    prisma.comment.create({ data: { seriesId: serie.id, parentId, body, status } });
  const a = await add("", undefined, "DELETED");
  const b = await add("", a.id, "DELETED");
  const c = await add("", b.id, "DELETED");
  const d = await add("sigue aquí", c.id);
  // Sin nada visible debajo, la cadena no se lista.
  const e = await add("", undefined, "DELETED");
  await add("", e.id, "DELETED");

  const anon = await playwright.request.newContext({ baseURL });
  try {
    const items = async (path: string) => (await (await anon.get(path)).json()).items;
    const roots = await items(url);
    expect(roots).toHaveLength(1);
    expect(roots[0]).toMatchObject({ id: a.id, status: "DELETED", replyCount: 1, replies: [{ id: b.id, status: "DELETED", replyCount: 1 }] });
    expect(await items(`/api/comments/${b.id}/replies`)).toMatchObject([{ id: c.id, status: "DELETED", replyCount: 1 }]);
    expect(await items(`/api/comments/${c.id}/replies`)).toMatchObject([{ id: d.id, body: "sigue aquí" }]);
    expect((await anon.get(`/api/comments/${a.id}`)).status()).toBe(200);

    // Un eslabón oculto esconde lo que cuelga de él: las lápidas de arriba no reaparecen.
    await verifiedUser(request, ANA);
    const ana = await prisma.user.findUniqueOrThrow({ where: { email: ANA.email } });
    for (const deletedAt of [null, new Date()]) {
      await prisma.comment.update({ where: { id: c.id }, data: { status: "HIDDEN", authorId: ana.id, deletedAt } });
      expect(await items(url)).toEqual([]);
      expect((await anon.get(`/api/comments/${a.id}`)).status()).toBe(404);
      // Su autor sí conserva la cadena.
      expect((await (await request.get(url)).json()).items).toMatchObject([{ id: a.id, replyCount: 1 }]);
    }

    // Un Moderador ve la cadena aunque el eslabón oculto sea ajeno.
    await prisma.comment.update({ where: { id: c.id }, data: { authorId: null } });
    await prisma.user.update({ where: { id: ana.id }, data: { role: "MODERATOR" } });
    expect((await (await request.get(url)).json()).items).toMatchObject([{ id: a.id, replyCount: 1 }]);
  } finally {
    await anon.dispose();
  }
});

test("en la página de la Serie se responde, se carga el resto de 10 en 10 y la lápida conserva las Respuestas (#73)", async ({ page }) => {
  const serie = await seedSeries();
  await page.goto(`/series/${serie.slug}#comentarios`);
  await verifiedUser(page.request, ANA);
  const { id: authorId } = await prisma.user.findUniqueOrThrow({ where: { email: ANA.email } });
  const padre = await prisma.comment.create({ data: { seriesId: serie.id, authorId, body: "padre", createdAt: new Date("2026-01-01") } });
  await prisma.comment.createMany({
    data: Array.from({ length: 13 }, (_, i) => ({
      seriesId: serie.id,
      parentId: padre.id,
      body: `resp${String(i + 1).padStart(2, "0")}`,
      createdAt: new Date(Date.UTC(2026, 0, 2, 0, i)),
    })),
  });
  await page.reload();
  const hilo = page.getByRole("region", { name: "Comentarios" });

  // Vista previa de 2; el resto se pide de 10 en 10.
  await expect(hilo.getByRole("article")).toHaveCount(3);
  await expect(hilo.getByRole("article").nth(1)).toContainText("resp01");
  await hilo.getByRole("button", { name: /Ver .*Respuesta/ }).click();
  await expect(hilo.getByRole("article")).toHaveCount(13);
  await hilo.getByRole("button", { name: /Ver .*Respuesta/ }).click();
  await expect(hilo.getByRole("article")).toHaveCount(14);

  // Responder abre un editor bajo el Comentario y la Respuesta aparece al final de la rama.
  await hilo.getByRole("article").first().getByRole("button", { name: "Responder" }).click();
  await hilo.getByRole("textbox", { name: "Tu Respuesta" }).fill("mi respuesta");
  // Hay dos editores (el del Hilo y el de la Respuesta): se publica desde el de la Respuesta.
  await hilo
    .locator("form")
    .filter({ has: page.getByRole("textbox", { name: "Tu Respuesta" }) })
    .getByRole("button", { name: "Publicar" })
    .click();
  await expect(hilo.getByRole("article").last()).toContainText("mi respuesta");
  await expect(hilo.getByRole("article").first().getByRole("button", { name: "Responder" })).toBeFocused();

  // Eliminar el padre con Respuestas deja la lápida y conserva las Respuestas.
  await accion(page, hilo.getByRole("article").first(), "Eliminar");
  await page.getByRole("alertdialog").getByRole("button", { name: "Eliminar" }).click();
  await expect(hilo.getByRole("article").first()).toContainText("Comentario eliminado");
  await expect(hilo.getByRole("article").last()).toContainText("mi respuesta");
});

for (const { nombre, ancho, corte } of [
  { nombre: "escritorio", ancho: 1280, corte: 4 },
  { nombre: "móvil", ancho: 390, corte: 3 },
]) {
  test(`en ${nombre} la sangría se corta en el nivel ${corte} con «continuar este hilo» (#73)`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    const serie = await seedSeries();
    let parentId: string | null = null;
    for (let nivel = 1; nivel <= 6; nivel++) {
      const row: { id: string } = await prisma.comment.create({
        data: { seriesId: serie.id, parentId, body: `nivel ${nivel}`, createdAt: new Date(Date.UTC(2026, 0, 1, 0, nivel)) },
      });
      parentId = row.id;
    }
    await page.goto(`/series/${serie.slug}#comentarios`);
    const hilo = page.getByRole("region", { name: "Comentarios" });
    await expect(hilo.getByRole("article").first()).toContainText("nivel 1");
    // La vista previa trae el nivel 2 y, al abrir una rama, también la vista previa de sus hijos:
    // solo se pulsa «Ver respuesta» cuando el nivel siguiente aún no está en pantalla.
    for (let nivel = 3; nivel <= corte; nivel++) {
      const articulo = hilo.getByRole("article").filter({ hasText: `nivel ${nivel}` });
      if ((await articulo.count()) === 0) {
        await hilo.getByRole("button", { name: /Ver .*Respuesta/ }).click();
      }
      await expect(articulo).toBeVisible();
    }
    await expect(hilo.getByRole("article").filter({ hasText: `nivel ${corte}` })).toBeVisible();
    await expect(hilo.getByRole("article").filter({ hasText: `nivel ${corte + 1}` })).toHaveCount(0);
    const continuar = hilo.getByRole("button", { name: "Continuar este hilo" });
    await expect(continuar).toBeVisible();

    // La rama se abre como hilo propio y reinicia la sangría.
    await continuar.click();
    await expect(hilo.getByRole("article").first()).toContainText(`nivel ${corte}`);
    await expect(hilo.getByRole("article").filter({ hasText: `nivel ${corte + 1}` })).toBeVisible();
  });
}

test("reaccionar es idempotente, se cambia y se quita, sin mover el total al cambiar (#74)", async ({ request, playwright, baseURL }) => {
  const serie = await seedSeries();
  const { id } = await prisma.comment.create({ data: { seriesId: serie.id, body: "uno" } });
  const url = `/api/comments/${id}/reaction`;
  await verifiedUser(request, ANA);

  const put = async (type: string) => (await request.put(url, { data: { type } })).json();
  expect(await put("LIKE")).toEqual({ likeCount: 1, reactions: { LIKE: 1 }, myReaction: "LIKE" });
  expect(await put("LIKE")).toEqual({ likeCount: 1, reactions: { LIKE: 1 }, myReaction: "LIKE" });
  expect(await put("SAD")).toEqual({ likeCount: 1, reactions: { SAD: 1 }, myReaction: "SAD" });

  const anon = await playwright.request.newContext({ baseURL });
  try {
    expect((await anon.put(url, { data: { type: "LIKE" } })).status()).toBe(401);
    expect((await anon.delete(url)).status()).toBe(401);
    const { items } = await (await anon.get(`/api/series/${serie.id}/comments`)).json();
    expect(items[0]).toMatchObject({ likeCount: 1, reactions: { SAD: 1 }, myReaction: null });
  } finally {
    await anon.dispose();
  }
  const mine = await (await request.get(`/api/series/${serie.id}/comments`)).json();
  expect(mine.items[0]).toMatchObject({ reactions: { SAD: 1 }, myReaction: "SAD" });

  for (const _ of [1, 2]) {
    const removed = await request.delete(url);
    expect(removed.status()).toBe(200);
    expect(await removed.json()).toEqual({ likeCount: 0, reactions: {}, myReaction: null });
  }

  // Sin reacciones negativas ni tipos fuera del set.
  expect((await request.put(url, { data: { type: "DISLIKE" } })).status()).toBe(400);
  // Borrar la cuenta arrastra sus Reacciones y el total baja con ellas.
  await request.put(url, { data: { type: "WOW" } });
  expect((await prisma.comment.findUniqueOrThrow({ where: { id } })).likeCount).toBe(1);

  // Lo oculto, lo eliminado y lo inexistente no admiten Reacciones.
  await prisma.comment.update({ where: { id }, data: { status: "DELETED" } });
  for (const target of [url, "/api/comments/no-existe/reaction"]) {
    expect((await request.put(target, { data: { type: "LIKE" } })).status()).toBe(404);
  }
  await prisma.user.delete({ where: { email: ANA.email } });
  expect((await prisma.comment.findUniqueOrThrow({ where: { id } })).likeCount).toBe(0);
});

test("Reacciones a la vez no descuadran el total (#74)", async ({ request }) => {
  const serie = await seedSeries();
  const { id } = await prisma.comment.create({ data: { seriesId: serie.id, body: "uno" } });
  await verifiedUser(request, ANA);
  const url = `/api/comments/${id}/reaction`;

  const responses = await Promise.all([1, 2, 3, 4].map(() => request.put(url, { data: { type: "LOVE" } })));
  expect(responses.map((r) => r.status())).toEqual([200, 200, 200, 200]);
  expect((await prisma.comment.findUniqueOrThrow({ where: { id } })).likeCount).toBe(1);
});

test("en la página de la Serie se reacciona, se cambia y se quita; sin sesión solo se ven los conteos (#74)", async ({ page }) => {
  const serie = await seedSeries();
  const { id } = await prisma.comment.create({ data: { seriesId: serie.id, body: "uno" } });
  await prisma.user.create({ data: { id: "bea", name: "Bea", email: "bea@example.com", username: "bea_lectora" } });
  await prisma.commentReaction.create({ data: { commentId: id, userId: "bea", type: "LOVE" } });
  await page.goto(`/series/${serie.slug}#comentarios`);
  const comentario = page.getByRole("region", { name: "Comentarios" }).getByRole("article");
  // Sin sesión se ve el conteo; pulsar el corazón lleva a Entrar y vuelve a este Comentario.
  await expect(comentario.getByRole("button")).toHaveCount(0);
  await expect(comentario.getByRole("link", { name: "Me encanta, 1. Entra para reaccionar" })).toHaveAttribute(
    "href",
    `/entrar?next=${encodeURIComponent(`/series/${serie.slug}#comentario-${id}`)}`,
  );

  await verifiedUser(page.request, ANA);
  await page.reload();
  const boton = (name: string) => comentario.getByRole("button", { name, exact: true });
  await boton("Me encanta, 1").click();
  await expect(boton("Me encanta, 2")).toHaveAttribute("aria-pressed", "true");
  // Las demás solo salen si alguien las usó: se eligen en el selector.
  await expect(boton("Divertido")).toHaveCount(0);
  await boton("Más Reacciones").click();
  await page.getByRole("dialog", { name: "Elige tu Reacción" }).getByRole("radio", { name: "Divertido" }).click();
  await expect(boton("Divertido, 1")).toHaveAttribute("aria-pressed", "true");
  await expect(boton("Me encanta, 1")).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => prisma.commentReaction.count({ where: { type: "LAUGH" } })).toBe(1);

  await page.reload();
  await expect(boton("Divertido, 1")).toHaveAttribute("aria-pressed", "true");
  await boton("Divertido, 1").click();
  await expect(boton("Divertido, 1")).toHaveCount(0);
  await expect.poll(() => prisma.commentReaction.count({ where: { type: "LAUGH" } })).toBe(0);
  expect(await prisma.commentReaction.count()).toBe(1);
});

test("una Reacción hecha tras responder sigue ahí al continuar el hilo y al volver (#74)", async ({ page }) => {
  const serie = await seedSeries();
  let parentId: string | null = null;
  for (let nivel = 1; nivel <= 5; nivel++) {
    const row: { id: string } = await prisma.comment.create({
      data: { seriesId: serie.id, parentId, body: `nivel ${nivel}`, createdAt: new Date(Date.UTC(2026, 0, 1, 0, nivel)) },
    });
    parentId = row.id;
  }
  await page.goto(`/series/${serie.slug}#comentarios`);
  await verifiedUser(page.request, ANA);
  await page.reload();
  const hilo = page.getByRole("region", { name: "Comentarios" });
  const nivel4 = hilo.getByRole("article").filter({ hasText: "nivel 4" });
  await expect(hilo.getByRole("article").filter({ hasText: "nivel 2" })).toBeVisible();
  for (const nivel of [3, 4]) {
    const articulo = hilo.getByRole("article").filter({ hasText: `nivel ${nivel}` });
    if ((await articulo.count()) === 0) await hilo.getByRole("button", { name: /Ver .*Respuesta/ }).click();
    await expect(articulo).toBeVisible();
  }

  await nivel4.getByRole("button", { name: "Responder" }).click();
  await hilo.getByRole("textbox", { name: "Tu Respuesta" }).fill("otra");
  await hilo
    .locator("form")
    .filter({ has: page.getByRole("textbox", { name: "Tu Respuesta" }) })
    .getByRole("button", { name: "Publicar" })
    .click();
  await expect(hilo.getByRole("textbox", { name: "Tu Respuesta" })).toHaveCount(0);
  await nivel4.getByRole("button", { name: "Más Reacciones" }).click();
  await page.getByRole("dialog", { name: "Elige tu Reacción" }).getByRole("radio", { name: "Bueno" }).click();
  const marcada = nivel4.getByRole("button", { name: "Bueno, 1", exact: true });
  await expect(marcada).toHaveAttribute("aria-pressed", "true");

  await hilo.getByRole("button", { name: "Continuar este hilo" }).click();
  await expect(marcada).toHaveAttribute("aria-pressed", "true");
  await hilo.getByRole("button", { name: "Volver al Hilo completo" }).click();
  // Al volver, las ramas se montan de nuevo desde la vista previa.
  for (const nivel of [3, 4]) {
    const articulo = hilo.getByRole("article").filter({ hasText: `nivel ${nivel}` });
    if ((await articulo.count()) === 0) await hilo.getByRole("button", { name: /Ver .*Respuesta/ }).first().click();
    await expect(articulo).toBeVisible();
  }
  await expect(marcada).toHaveAttribute("aria-pressed", "true");
});

test("solo el autor edita, y solo durante 15 minutos (#75)", async ({ request, playwright, baseURL }) => {
  const serie = await seedSeries();
  const url = `/api/series/${serie.id}/comments`;
  await verifiedUser(request, ANA);
  const { id } = await (await request.post(url, { data: { body: "con errata" } })).json();
  const one = `/api/comments/${id}`;
  const publishedAgo = (seconds: number) =>
    prisma.comment.update({ where: { id }, data: { createdAt: new Date(Date.now() - seconds * 1000) } });

  const anon = await playwright.request.newContext({ baseURL, extraHTTPHeaders: ORIGIN });
  try {
    expect((await anon.patch(one, { data: { body: "x" } })).status()).toBe(401);
    await verifiedUser(anon, { email: "beto@example.com", password: ANA.password, username: "beto", name: "Beto" });
    expect((await anon.patch(one, { data: { body: "x" } })).status()).toBe(403);
  } finally {
    await anon.dispose();
  }

  expect((await request.patch(one, { data: { body: "  " } })).status()).toBe(400);
  expect((await request.patch("/api/comments/no-existe", { data: { body: "x" } })).status()).toBe(404);

  await publishedAgo(14 * 60);
  const edited = await request.patch(one, { data: { body: "  sin errata  " } });
  expect(edited.status()).toBe(200);
  expect(await edited.json()).toEqual({ body: "sin errata", editedAt: expect.any(String), mentions: [] });
  const { items } = await (await request.get(url)).json();
  expect(items[0]).toMatchObject({ body: "sin errata", editedAt: expect.any(String) });

  // Lo oculto por un Moderador no se reescribe.
  await prisma.comment.update({ where: { id }, data: { status: "HIDDEN" } });
  expect((await request.patch(one, { data: { body: "otra cosa" } })).status()).toBe(404);
  await prisma.comment.update({ where: { id }, data: { status: "VISIBLE" } });

  await publishedAgo(15 * 60 + 1);
  const late = await request.patch(one, { data: { body: "tarde" } });
  expect(late.status()).toBe(403);
  expect(await late.json()).toEqual({ error: "EDIT_WINDOW_CLOSED" });
  expect((await prisma.comment.findUniqueOrThrow({ where: { id } })).body).toBe("sin errata");
});

test("en la página de la Serie el autor edita su Comentario y queda «editado» (#75)", async ({ page }) => {
  const serie = await seedSeries();
  await verifiedUser(page.request, ANA);
  await page.request.post(`/api/series/${serie.id}/comments`, { data: { body: "con errata" } });

  await page.goto(`/series/${serie.slug}#comentarios`);
  const hilo = page.getByRole("region", { name: "Comentarios" });
  await accion(page, hilo.getByRole("article"), "Editar");
  await expect(hilo.locator(".ProseMirror")).toHaveText("con errata");
  // El cursor espera al final del texto, listo para seguir.
  await expect(hilo.locator(".ProseMirror")).toBeFocused();
  await page.keyboard.type(" más");
  await expect(hilo.locator(".ProseMirror")).toHaveText("con errata más");
  await hilo.getByRole("textbox", { name: "Editar tu Comentario" }).fill("sin errata");
  await hilo.getByRole("button", { name: "Guardar" }).click();

  await expect(hilo.getByText("sin errata")).toBeVisible();
  await expect(hilo.getByText("editado", { exact: true })).toBeVisible();
  await page.reload();
  await expect(hilo.getByText("editado", { exact: true })).toBeVisible();
});

test("Reacción de Hilo: una por Usuario en la Serie y en cada Capítulo, con conteos públicos e independientes (#76)", async ({ request, playwright, baseURL }) => {
  const { serie, chapter } = await serieConCapitulo();
  const serieUrl = `/api/series/${serie.id}/reactions`;
  const chapterUrl = `/api/chapters/${chapter.id}/reactions`;
  await verifiedUser(request, ANA);

  const put = async (url: string, type: string) => (await request.put(url, { data: { type } })).json();
  expect(await put(serieUrl, "LIKE")).toEqual({ reactions: { LIKE: 1 }, myReaction: "LIKE" });
  expect(await put(serieUrl, "SAD")).toEqual({ reactions: { SAD: 1 }, myReaction: "SAD" });
  expect(await put(chapterUrl, "WOW")).toEqual({ reactions: { WOW: 1 }, myReaction: "WOW" });
  expect((await request.put(serieUrl, { data: { type: "DISLIKE" } })).status()).toBe(400);

  const anon = await playwright.request.newContext({ baseURL });
  try {
    expect((await anon.put(serieUrl, { data: { type: "LIKE" } })).status()).toBe(401);
    expect((await anon.delete(chapterUrl)).status()).toBe(401);
    expect(await (await anon.get(serieUrl)).json()).toEqual({ reactions: { SAD: 1 }, myReaction: null });
    expect(await (await anon.get(chapterUrl)).json()).toEqual({ reactions: { WOW: 1 }, myReaction: null });
  } finally {
    await anon.dispose();
  }

  // Repetir a la vez no duplica: la de la Serie (sin Capítulo) también es única.
  await Promise.all([1, 2, 3, 4].map(() => request.put(serieUrl, { data: { type: "LOVE" } })));
  expect(await (await request.get(serieUrl)).json()).toEqual({ reactions: { LOVE: 1 }, myReaction: "LOVE" });

  for (const _ of [1, 2]) {
    expect(await (await request.delete(serieUrl)).json()).toEqual({ reactions: {}, myReaction: null });
  }
  expect(await (await request.get(chapterUrl)).json()).toEqual({ reactions: { WOW: 1 }, myReaction: "WOW" });
  expect((await request.get("/api/series/no-existe/reactions")).status()).toBe(404);
  expect((await request.put("/api/chapters/no-existe/reactions", { data: { type: "LIKE" } })).status()).toBe(404);
});

test("en la Serie y en el Capítulo la barra de Reacción de Hilo va aparte; sin sesión solo se ven los conteos (#76)", async ({ page }) => {
  const { serie } = await serieLegible();
  await prisma.user.create({ data: { id: "bea", name: "Bea", email: "bea@example.com", username: "bea_lectora" } });
  await prisma.threadReaction.create({ data: { userId: "bea", seriesId: serie.id, type: "LOVE" } });
  const barra = page.getByLabel("Reacción de Hilo");
  const boton = (name: string) => barra.getByRole("radio", { name, exact: true });

  await page.goto(`/series/${serie.slug}#comentarios`);
  // Las cinco siempre a la vista; sin sesión llevan a Entrar y vuelven a este Hilo.
  await expect(barra.getByRole("link")).toHaveCount(5);
  await expect(barra.getByRole("link", { name: "Me encanta, 1. Entra para reaccionar" })).toHaveAttribute(
    "href",
    `/entrar?next=${encodeURIComponent(`/series/${serie.slug}#comentarios`)}`,
  );

  await verifiedUser(page.request, ANA);
  await page.reload();
  await boton("Me encanta, 1").click();
  await expect(boton("Me encanta, 2")).toBeChecked();
  await expect.poll(() => prisma.threadReaction.count({ where: { type: "LOVE" } })).toBe(2);
  await boton("Divertido").click();
  await expect(boton("Divertido, 1")).toBeChecked();
  await expect.poll(() => prisma.threadReaction.count({ where: { type: "LAUGH" } })).toBe(1);
  await page.reload();
  await expect(boton("Divertido, 1")).toBeChecked();

  // El Capítulo lleva su propio conteo.
  await page.goto(`/series/${serie.slug}/capitulo/capitulo-1`);
  await expect(page.getByText("¿Qué te pareció el Capítulo?")).toBeVisible();
  await expect(boton("Divertido")).not.toBeChecked();
  await boton("Bueno").click();
  await expect(boton("Bueno, 1")).toBeChecked();
  await expect.poll(() => prisma.threadReaction.count()).toBe(3);
  await boton("Bueno, 1").click();
  await expect(boton("Bueno")).not.toBeChecked();
  await expect.poll(() => prisma.threadReaction.count()).toBe(2);
});

test("los enlaces exigen una cuenta de 24 h, al publicar y al editar, y unas marcas sin texto no pasan", async ({ request }) => {
  const serie = await seedSeries();
  await verifiedUser(request, ANA);
  const url = `/api/series/${serie.id}/comments`;
  const body = "mira [esto](https://ejemplo.com/x)";

  const pronto = await request.post(url, { data: { body } });
  expect(pronto.status()).toBe(403);
  expect(await pronto.json()).toEqual({ error: "LINKS_TOO_NEW" });
  // Una dirección suelta es texto, como siempre.
  const { id } = await (await request.post(url, { data: { body: "mira https://ejemplo.com/x" } })).json();
  expect((await request.patch(`/api/comments/${id}`, { data: { body } })).status()).toBe(403);

  await prisma.user.update({ where: { email: ANA.email }, data: { createdAt: new Date("2026-01-01") } });
  expect((await request.patch(`/api/comments/${id}`, { data: { body } })).status()).toBe(200);
  // Solo marcas, sin nada que leer, cuenta como vacío.
  const vacio = await request.patch(`/api/comments/${id}`, { data: { body: "[ ](https://ejemplo.com)" } });
  expect(vacio.status()).toBe(400);
  expect(await vacio.json()).toEqual({ error: "EMPTY_BODY" });
});

test("el formato se ve al escribir, se publica igual y se vuelve a abrir al editar", async ({ page }) => {
  const serie = await seedSeries();
  await verifiedUser(page.request, ANA);
  await prisma.user.update({ where: { email: ANA.email }, data: { createdAt: new Date("2026-01-01") } });
  await page.goto(`/series/${serie.slug}#comentarios`);
  const hilo = page.getByRole("region", { name: "Comentarios" });
  const texto = hilo.getByRole("textbox", { name: "Tu Comentario" });
  const boton = (name: string) => hilo.getByRole("button", { name, exact: true });

  await texto.click();
  await expect(boton("Negrita")).toBeEnabled();
  await page.keyboard.type("2 * 3 ");
  await boton("Negrita").click();
  await expect(boton("Negrita")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.type("fuerte");
  await boton("Negrita").click();
  await boton("Cursiva").click();
  await page.keyboard.type(" suave");
  await boton("Cursiva").click();
  await expect(texto.locator("strong")).toHaveText("fuerte");
  await expect(texto.locator("em")).toHaveText(" suave");
  await page.keyboard.type(" ");
  // Escape cierra el cuadro del enlace y se sigue escribiendo.
  await boton("Enlace").click();
  await expect(page.getByRole("textbox", { name: "Dirección" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("textbox", { name: "Dirección" })).toHaveCount(0);
  await expect(texto).toBeFocused();
  await boton("Enlace").click();
  await page.getByRole("textbox", { name: "Dirección" }).fill("ejemplo.com/x");
  await page.getByRole("button", { name: "Aplicar" }).click();
  await expect(texto.locator("a")).toHaveText("ejemplo.com/x");
  await boton("Publicar").click();

  const comentario = hilo.getByRole("article");
  await expect(comentario.locator("strong")).toHaveText("fuerte");
  await expect(comentario.locator("em")).toHaveText("suave");
  const enlace = comentario.getByRole("link", { name: "ejemplo.com/x" });
  await expect(enlace).toHaveAttribute("href", "https://ejemplo.com/x");
  await expect(enlace).toHaveAttribute("rel", /nofollow/);
  // El texto del enlace no es la dirección: se ve a dónde lleva.
  await expect(comentario).toContainText("(ejemplo.com)");
  const { body } = await prisma.comment.findFirstOrThrow();
  expect(body).toBe("2 \\* 3 **fuerte** *suave* [ejemplo.com/x](https://ejemplo.com/x)");

  await accion(page, comentario, "Editar");
  await expect(comentario.locator(".ProseMirror strong")).toHaveText("fuerte");
  await expect(comentario.locator(".ProseMirror a")).toHaveText("ejemplo.com/x");
});

test("la línea del hilo pliega la rama y lo escrito en «Responder» sobrevive a cerrarlo", async ({ page }) => {
  const serie = await seedSeries();
  const { id: parentId } = await prisma.comment.create({ data: { seriesId: serie.id, body: "padre" } });
  await prisma.comment.create({ data: { seriesId: serie.id, parentId, body: "hija" } });
  await page.goto(`/series/${serie.slug}#comentarios`);
  await verifiedUser(page.request, ANA);
  await page.reload();
  const hilo = page.getByRole("region", { name: "Comentarios" });

  // Plegar y desplegar con el teclado: el foco pasa de un botón al otro.
  const plegar = hilo.getByRole("button", { name: "Plegar las Respuestas a Usuario eliminado" }).first();
  const mostrar = hilo.getByRole("button", { name: "Mostrar 1 Respuesta" });
  await plegar.click();
  await expect(hilo.getByRole("article")).toHaveCount(1);
  await expect(mostrar).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(hilo.getByRole("article")).toHaveCount(2);
  await expect(plegar).toBeFocused();

  const responder = hilo.getByRole("article").first().getByRole("button", { name: "Responder" });
  const respuesta = hilo.getByRole("textbox", { name: "Tu Respuesta" });
  await responder.click();
  await expect(respuesta).toBeFocused();
  await respuesta.fill("a medias");
  await hilo.getByRole("button", { name: "Cancelar" }).click();
  await expect(respuesta).toHaveCount(0);
  await expect(responder).toBeFocused();
  await responder.click();
  await expect(respuesta).toHaveText("a medias");
});

test("lo que se responde o publica se ve al momento, con Respuestas sin cargar y también en «Mejores»", async ({ page }) => {
  const serie = await seedSeries();
  const { id: parentId } = await prisma.comment.create({ data: { seriesId: serie.id, body: "padre" } });
  await prisma.comment.createMany({
    data: Array.from({ length: 5 }, (_, i) => ({ seriesId: serie.id, parentId, body: `vieja ${i + 1}`, createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)) })),
  });
  await page.goto(`/series/${serie.slug}#comentarios`);
  await verifiedUser(page.request, ANA);
  await page.reload();
  const hilo = page.getByRole("region", { name: "Comentarios" });

  await hilo.getByRole("article").first().getByRole("button", { name: "Responder" }).click();
  await hilo.getByRole("textbox", { name: "Tu Respuesta" }).fill("la mía");
  await hilo.locator("form").filter({ has: page.getByRole("textbox", { name: "Tu Respuesta" }) }).getByRole("button", { name: "Publicar" }).click();
  await expect(hilo.getByRole("article").last()).toContainText("la mía");
  await expect(hilo.getByText("Respuesta publicada")).toBeAttached();

  // Al cargar las que faltaban queda la última y no sale dos veces.
  await hilo.getByRole("button", { name: "Ver 3 Respuestas más" }).click();
  await expect(hilo.getByRole("article")).toHaveCount(7);
  await expect(hilo.getByRole("article").last()).toContainText("la mía");

  await prisma.comment.updateMany({ data: { createdAt: new Date(Date.UTC(2026, 0, 2)) } }); // fuera del límite de frecuencia
  await hilo.getByRole("radio", { name: "Mejores" }).click();
  const texto = hilo.getByRole("textbox", { name: "Tu Comentario" });
  await texto.fill("recién llegado");
  await hilo.getByRole("button", { name: "Publicar" }).click();
  await expect(hilo.getByRole("article").first()).toContainText("recién llegado");
  // La caja se recoge y suelta el foco: en el móvil baja el teclado.
  await expect(hilo.getByRole("toolbar", { name: "Formato" })).toHaveCount(0);
  await expect(texto).not.toBeFocused();
});

test("lo publicado también se ve en el corte de la sangría y con una rama abierta aparte", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const serie = await seedSeries();
  let parentId: string | null = null;
  for (const [i, body] of ["nivel 1", "nivel 2", "nivel 3", "nivel 4"].entries()) {
    const row: { id: string } = await prisma.comment.create({ data: { seriesId: serie.id, parentId, body, createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)) } });
    parentId = row.id;
  }
  await verifiedUser(page.request, ANA);
  await page.goto(`/series/${serie.slug}#comentarios`);
  const hilo = page.getByRole("region", { name: "Comentarios" });
  const nivel3 = hilo.getByRole("article").filter({ hasText: "nivel 3" });
  await expect(hilo.getByRole("article").first()).toBeVisible();
  if ((await nivel3.count()) === 0) await hilo.getByRole("button", { name: /^Ver .*Respuesta/ }).click();

  await nivel3.getByRole("button", { name: "Responder" }).click();
  await hilo.getByRole("textbox", { name: "Tu Respuesta" }).fill("la mía");
  await hilo.locator("form").filter({ has: page.getByRole("textbox", { name: "Tu Respuesta" }) }).getByRole("button", { name: "Publicar" }).click();
  await expect(hilo.getByRole("article").last()).toContainText("la mía");

  await hilo.getByRole("button", { name: "Continuar este hilo" }).click();
  await expect(hilo.getByRole("article").first()).toContainText("nivel 3");
  await expect(hilo.getByRole("article").last()).toContainText("la mía");
  await prisma.comment.updateMany({ data: { createdAt: new Date(Date.UTC(2026, 0, 2)) } }); // fuera del límite de frecuencia
  await hilo.getByRole("textbox", { name: "Tu Comentario" }).fill("uno general");
  await hilo.getByRole("button", { name: "Publicar" }).click();
  await expect(hilo.getByRole("article").first()).toContainText("uno general");
  await expect(hilo.getByRole("button", { name: "Volver al Hilo completo" })).toHaveCount(0);
});

test("un Comentario muy largo se corta con «Leer más»", async ({ page }) => {
  const serie = await seedSeries();
  await prisma.comment.create({ data: { seriesId: serie.id, body: `inicio${"\n".repeat(200)}fin` } });
  await page.goto(`/series/${serie.slug}#comentarios`);
  const comentario = page.getByRole("region", { name: "Comentarios" }).getByRole("article");
  const alto = async () => (await comentario.boundingBox())!.height;

  await expect(comentario.getByRole("button", { name: "Leer más" })).toBeVisible();
  expect(await alto()).toBeLessThan(500);
  await comentario.getByRole("button", { name: "Leer más" }).click();
  await expect(comentario.getByRole("button", { name: "Leer más" })).toHaveCount(0);
  expect(await alto()).toBeGreaterThan(3000);
});
