import type { APIRequestContext } from "@playwright/test";

import { prisma } from "../src/lib/db";
import { ORIGIN, verifiedUser } from "./support/auth";
import { expect, test } from "./support/db";
import { seedSeries } from "./support/seed";

const ANA = { email: "ana@example.com", password: "contrasena-larga-123", username: "ana_lectora" };
const BEA = { ...ANA, email: "bea@example.com", username: "bea_lectora" };
const MOD = { ...ANA, email: "mod@example.com", username: "mod_lectora" };

const idDe = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;

/** Sesión de Moderador en `request`: el rol se asigna por SQL (docs/specs/comments.md). */
async function moderador(request: APIRequestContext) {
  await verifiedUser(request, MOD);
  await prisma.user.update({ where: { email: MOD.email }, data: { role: "MODERATOR" } });
}

test("la cola exige el rol y solo muestra Reportes abiertos, con sus padres (#80)", async ({ request, playwright, baseURL }) => {
  const ana = await playwright.request.newContext({ baseURL });
  const anon = await playwright.request.newContext({ baseURL });
  try {
    const serie = await seedSeries();
    await verifiedUser(ana, ANA);
    await verifiedUser(request, BEA);
    const authorId = await idDe(ANA.email);
    const reporterId = await idDe(BEA.email);
    const base = { seriesId: serie.id, authorId };
    const padre = await prisma.comment.create({ data: { ...base, body: "padre" } });
    const hijo = await prisma.comment.create({ data: { ...base, parentId: padre.id, body: "compra aquí" } });
    const abierto = await prisma.commentReport.create({
      data: { commentId: hijo.id, reporterId, reason: "SPAM", note: "enlaces" },
    });
    await prisma.commentReport.create({ data: { commentId: padre.id, reporterId, reason: "ABUSE", status: "DISMISSED" } });

    const url = "/api/moderation/reports";
    expect((await anon.get(url)).status()).toBe(401);
    const sinRol = await request.get(url);
    expect(sinRol.status()).toBe(403);
    expect(await sinRol.json()).toEqual({ error: "FORBIDDEN" });

    await prisma.user.update({ where: { id: reporterId }, data: { role: "MODERATOR" } });
    const cola = await request.get(url);
    expect(cola.status()).toBe(200);
    const data = await cola.json();
    expect(data.nextCursor).toBeNull();
    expect(data.items).toHaveLength(1);
    expect(data.items[0]).toMatchObject({
      id: abierto.id,
      reason: "SPAM",
      note: "enlaces",
      reporter: BEA.username,
      reportCount: 1,
      comment: { id: hijo.id, body: "compra aquí", status: "VISIBLE", authorId, author: { username: ANA.username } },
      parents: [{ id: padre.id, body: "padre" }],
    });
    expect(JSON.stringify(data)).not.toContain("@example.com");
  } finally {
    await ana.dispose();
    await anon.dispose();
  }
});

test("ocultar quita la rama, restaurar la devuelve y eliminar deja lápida sin servir el cuerpo (#80)", async ({ request, playwright, baseURL }) => {
  const ana = await playwright.request.newContext({ baseURL });
  const anon = await playwright.request.newContext({ baseURL });
  try {
    const serie = await seedSeries();
    await verifiedUser(ana, ANA);
    await moderador(request);
    const base = { seriesId: serie.id, authorId: await idDe(ANA.email) };
    const padre = await prisma.comment.create({ data: { ...base, body: "texto retirado" } });
    await prisma.comment.create({ data: { ...base, parentId: padre.id, body: "respuesta" } });
    const reporte = await prisma.commentReport.create({
      data: { commentId: padre.id, reporterId: await idDe(MOD.email), reason: "SPAM" },
    });
    const url = `/api/comments/${padre.id}/moderation`;
    const hilo = `/api/series/${serie.id}/comments`;
    const items = async (who: APIRequestContext) => (await (await who.get(hilo)).json()).items;

    expect((await anon.patch(url, { data: { action: "hide" } })).status()).toBe(401);
    expect((await ana.patch(url, { data: { action: "hide" } })).status()).toBe(403);
    expect((await request.patch(url, { data: { action: "otra" } })).status()).toBe(400);

    expect((await request.patch(url, { data: { action: "hide" } })).status()).toBe(204);
    expect(await items(anon)).toEqual([]);
    expect(await items(ana)).toMatchObject([{ id: padre.id, status: "HIDDEN", body: "texto retirado" }]);

    expect((await request.patch(url, { data: { action: "restore" } })).status()).toBe(204);
    expect(await items(anon)).toMatchObject([{ id: padre.id, status: "VISIBLE", replyCount: 1 }]);

    // El DELETE del Comentario y la acción `delete` son la misma eliminación.
    expect((await request.delete(`/api/comments/${padre.id}`)).status()).toBe(204);
    const despues = await items(anon);
    expect(despues).toMatchObject([{ id: padre.id, status: "DELETED", body: "", replyCount: 1 }]);
    expect(JSON.stringify([despues, await items(request), await items(ana)])).not.toContain("texto retirado");
    // Se conserva para auditoría y los Reportes quedan resueltos por quien eliminó.
    expect(await prisma.comment.findUniqueOrThrow({ where: { id: padre.id } })).toMatchObject({
      body: "texto retirado",
      deletedById: await idDe(MOD.email),
    });
    expect(await prisma.commentReport.findUniqueOrThrow({ where: { id: reporte.id } })).toMatchObject({
      status: "RESOLVED",
      resolvedById: await idDe(MOD.email),
    });
    // Lo eliminado no vuelve.
    expect((await request.patch(url, { data: { action: "restore" } })).status()).toBe(404);
  } finally {
    await ana.dispose();
    await anon.dispose();
  }
});

test("resolver o descartar un Reporte lo saca de la cola (#80)", async ({ request }) => {
  const serie = await seedSeries();
  await moderador(request);
  const comment = await prisma.comment.create({ data: { seriesId: serie.id, body: "algo" } });
  const reporte = await prisma.commentReport.create({ data: { commentId: comment.id, reason: "OTHER" } });
  const url = `/api/moderation/reports/${reporte.id}`;

  expect((await request.patch(url, { data: { status: "open" } })).status()).toBe(400);
  expect((await request.patch(url, { data: { status: "dismissed" } })).status()).toBe(204);
  expect((await (await request.get("/api/moderation/reports")).json()).items).toEqual([]);
  expect((await request.patch("/api/moderation/reports/no-existe", { data: { status: "resolved" } })).status()).toBe(404);
});

test("bloquear impide comentar y oculta los Comentarios; desbloquear no los restaura (#80)", async ({ request, playwright, baseURL }) => {
  const ana = await playwright.request.newContext({ baseURL });
  const anon = await playwright.request.newContext({ baseURL });
  try {
    const serie = await seedSeries();
    await verifiedUser(ana, ANA);
    await moderador(request);
    const authorId = await idDe(ANA.email);
    await prisma.comment.create({
      data: { seriesId: serie.id, authorId, body: "spam", createdAt: new Date(Date.now() - 3600_000) },
    });
    const url = `/api/moderation/users/${authorId}/comments-block`;
    const hilo = `/api/series/${serie.id}/comments`;

    expect((await ana.post(url, { data: { reason: "spam" } })).status()).toBe(403);
    expect((await request.post(url, { data: {} })).status()).toBe(400);
    expect((await request.post(url, { data: { reason: "spam" } })).status()).toBe(204);

    const publicar = await ana.post(hilo, { data: { body: "otra vez" } });
    expect(publicar.status()).toBe(403);
    expect(await publicar.json()).toEqual({ error: "COMMENTS_BLOCKED" });
    expect((await (await anon.get(hilo)).json()).items).toEqual([]);

    expect((await request.delete(url)).status()).toBe(204);
    expect((await (await anon.get(hilo)).json()).items).toEqual([]);
    expect((await ana.post(hilo, { data: { body: "ya puedo" } })).status()).toBe(201);
  } finally {
    await ana.dispose();
    await anon.dispose();
  }
});

test("borrar la cuenta anonimiza sus Comentarios y conserva los Hilos (#80)", async ({ request, playwright, baseURL }) => {
  const anon = await playwright.request.newContext({ baseURL });
  try {
    const serie = await seedSeries();
    await verifiedUser(request, ANA);
    const padre = await prisma.comment.create({
      data: { seriesId: serie.id, authorId: await idDe(ANA.email), body: "se queda" },
    });
    await prisma.comment.create({ data: { seriesId: serie.id, parentId: padre.id, body: "respuesta" } });

    const borrada = await request.post("/api/auth/delete-user", { data: { password: ANA.password }, headers: ORIGIN });
    expect(borrada.status()).toBe(200);

    const { items } = await (await anon.get(`/api/series/${serie.id}/comments`)).json();
    expect(items).toMatchObject([{ id: padre.id, body: "se queda", author: null, replyCount: 1 }]);
  } finally {
    await anon.dispose();
  }
});

test("un Moderador atiende la cola: oculta, restaura desde el Hilo, bloquea y descarta (#80)", async ({ page, playwright, baseURL }) => {
  const ana = await playwright.request.newContext({ baseURL });
  const anon = await playwright.request.newContext({ baseURL });
  try {
    const serie = await seedSeries();
    await verifiedUser(ana, ANA);
    await moderador(page.request);
    const comment = await prisma.comment.create({
      data: { seriesId: serie.id, authorId: await idDe(ANA.email), body: "compra aquí" },
    });
    await prisma.commentReport.create({ data: { commentId: comment.id, reason: "SPAM" } });
    const visibles = async () => (await (await anon.get(`/api/series/${serie.id}/comments`)).json()).items.length;

    await page.goto("/ajustes");
    await page.getByRole("link", { name: "Cola de Reportes" }).click();
    await expect(page.getByText("compra aquí")).toBeVisible();
    await page.getByRole("button", { name: "Ocultar" }).click();
    await expect(page.getByRole("button", { name: "Restaurar" })).toBeVisible();
    expect(await visibles()).toBe(0);

    await page.goto(`/series/${serie.slug}#comentarios`);
    const hilo = page.getByRole("region", { name: "Comentarios" });
    await expect(hilo.getByText("Oculto por moderación")).toBeVisible();
    await hilo.getByRole("button", { name: /^Más acciones/ }).click();
    await page.getByRole("menuitem", { name: "Restaurar" }).click();
    await expect(hilo.getByText("Oculto por moderación")).toBeHidden();
    expect(await visibles()).toBe(1);

    await page.goto("/moderacion");
    await page.getByRole("button", { name: "Bloquear cuenta" }).click();
    const dialogo = page.getByRole("alertdialog");
    await dialogo.getByRole("textbox", { name: "Motivo del bloqueo" }).fill("spam");
    await dialogo.getByRole("button", { name: "Bloquear" }).click();
    await expect(page.getByRole("button", { name: "Desbloquear cuenta" })).toBeVisible();
    expect(await visibles()).toBe(0);

    await page.getByRole("button", { name: "Descartar" }).click();
    await expect(page.getByText("No hay Reportes abiertos.")).toBeVisible();
  } finally {
    await ana.dispose();
    await anon.dispose();
  }
});

test("eliminar un Comentario oculto no devuelve su rama (#80)", async ({ request, playwright, baseURL }) => {
  const ana = await playwright.request.newContext({ baseURL });
  const anon = await playwright.request.newContext({ baseURL });
  try {
    const serie = await seedSeries();
    await verifiedUser(ana, ANA);
    await moderador(request);
    const padre = await prisma.comment.create({ data: { seriesId: serie.id, authorId: await idDe(ANA.email), body: "padre" } });
    const hijo = await prisma.comment.create({ data: { seriesId: serie.id, parentId: padre.id, body: "respuesta" } });

    expect((await request.patch(`/api/comments/${padre.id}/moderation`, { data: { action: "hide" } })).status()).toBe(204);
    expect((await ana.delete(`/api/comments/${padre.id}`)).status()).toBe(204);

    expect((await (await anon.get(`/api/series/${serie.id}/comments`)).json()).items).toEqual([]);
    expect((await anon.get(`/api/comments/${hijo.id}`)).status()).toBe(404);
  } finally {
    await ana.dispose();
    await anon.dispose();
  }
});

test("bajo un Comentario oculto ni un Moderador responde, reacciona o reporta (#80)", async ({ request }) => {
  const serie = await seedSeries();
  await moderador(request);
  const padre = await prisma.comment.create({ data: { seriesId: serie.id, body: "padre", status: "HIDDEN" } });
  const hijo = await prisma.comment.create({ data: { seriesId: serie.id, parentId: padre.id, body: "respuesta" } });
  const url = `/api/comments/${hijo.id}`;

  expect((await request.post(`${url}/replies`, { data: { body: "otra" } })).status()).toBe(404);
  expect((await request.put(`${url}/reaction`, { data: { type: "LIKE" } })).status()).toBe(404);
  expect((await request.post(`${url}/reports`, { data: { reason: "SPAM" } })).status()).toBe(404);
});

test("con los comentarios bloqueados no se edita uno restaurado (#80)", async ({ request, playwright, baseURL }) => {
  const ana = await playwright.request.newContext({ baseURL });
  try {
    const serie = await seedSeries();
    await verifiedUser(ana, ANA);
    await moderador(request);
    const authorId = await idDe(ANA.email);
    const { id } = await prisma.comment.create({ data: { seriesId: serie.id, authorId, body: "antes" } });

    expect((await request.post(`/api/moderation/users/${authorId}/comments-block`, { data: { reason: "spam" } })).status()).toBe(204);
    expect((await request.patch(`/api/comments/${id}/moderation`, { data: { action: "restore" } })).status()).toBe(204);

    const editar = await ana.patch(`/api/comments/${id}`, { data: { body: "despues" } });
    expect(editar.status()).toBe(403);
    expect(await editar.json()).toEqual({ error: "COMMENTS_BLOCKED" });
  } finally {
    await ana.dispose();
  }
});

test("una Respuesta que coincide con la eliminación del padre no se crea (#80)", async ({ request }) => {
  const serie = await seedSeries();
  await verifiedUser(request, ANA);
  const { id } = await prisma.comment.create({ data: { seriesId: serie.id, body: "padre" } });
  let pending!: ReturnType<typeof request.post>;
  // La eliminación sigue sin confirmar mientras llega la Respuesta.
  await prisma.$transaction(async (tx) => {
    await tx.comment.update({ where: { id }, data: { status: "DELETED" } });
    pending = request.post(`/api/comments/${id}/replies`, { data: { body: "tarde" } });
    await new Promise((resolve) => setTimeout(resolve, 1000));
  });
  expect((await pending).status()).toBe(404);
  expect(await prisma.comment.count()).toBe(1);
});

test("lo eliminado estando oculto y sin Respuestas no se lista a nadie (#80)", async ({ request, playwright, baseURL }) => {
  const ana = await playwright.request.newContext({ baseURL });
  try {
    const serie = await seedSeries();
    await verifiedUser(ana, ANA);
    await moderador(request);
    const { id } = await prisma.comment.create({
      data: { seriesId: serie.id, authorId: await idDe(ANA.email), body: "solo", status: "HIDDEN" },
    });

    expect((await ana.delete(`/api/comments/${id}`)).status()).toBe(204);

    for (const who of [ana, request]) {
      expect((await (await who.get(`/api/series/${serie.id}/comments`)).json()).items).toEqual([]);
    }
  } finally {
    await ana.dispose();
  }
});
