import type { APIRequestContext } from "@playwright/test";

import { prisma } from "../src/lib/db";
import { verifiedUser } from "./support/auth";
import { expect, test } from "./support/db";
import { seedSeries } from "./support/seed";

const ANA = { email: "ana@example.com", password: "contrasena-larga-123", username: "ana_lectora" };
const BEA = { ...ANA, email: "bea@example.com", username: "bea_lectora" };

const idDe = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;

/** Un Comentario de Ana y Bea con la sesión iniciada en `request`. */
async function comentarioAjeno(request: APIRequestContext, ana: APIRequestContext) {
  const serie = await seedSeries();
  await verifiedUser(ana, ANA);
  await verifiedUser(request, BEA);
  const authorId = await idDe(ANA.email);
  const { id } = await prisma.comment.create({ data: { seriesId: serie.id, authorId, body: "compra aquí" } });
  return { serie, authorId, id, url: `/api/comments/${id}/reports` };
}

test("reportar un Comentario ajeno: 201, el propio 400 y el repetido 409 (#79)", async ({ request, playwright, baseURL }) => {
  const ana = await playwright.request.newContext({ baseURL });
  const anon = await playwright.request.newContext({ baseURL });
  try {
    const { id, url } = await comentarioAjeno(request, ana);

    expect((await anon.post(url, { data: { reason: "SPAM" } })).status()).toBe(401);

    const propio = await ana.post(url, { data: { reason: "SPAM" } });
    expect(propio.status()).toBe(400);
    expect(await propio.json()).toEqual({ error: "CANNOT_REPORT_OWN" });

    for (const data of [{}, { reason: "OTRO" }, { reason: "OTHER", note: 5 }, { reason: "OTHER", note: "a".repeat(501) }]) {
      expect((await request.post(url, { data })).status()).toBe(400);
    }

    const creado = await request.post(url, { data: { reason: "OTHER", note: "  enlaces raros  " } });
    expect(creado.status()).toBe(201);
    expect(await creado.json()).toEqual({ id: expect.any(String), status: "OPEN" });
    // No hay API que lea Reportes hasta la cola de Moderador (#80).
    expect(await prisma.commentReport.findFirstOrThrow()).toMatchObject({
      commentId: id,
      reporterId: await idDe(BEA.email),
      reason: "OTHER",
      note: "enlaces raros",
    });

    const repetido = await request.post(url, { data: { reason: "SPAM" } });
    expect(repetido.status()).toBe(409);
    expect(await repetido.json()).toEqual({ error: "ALREADY_REPORTED" });
    expect(await prisma.commentReport.count()).toBe(1);
  } finally {
    await ana.dispose();
    await anon.dispose();
  }
});

test("solo se reporta un Comentario visible para quien reporta (#79)", async ({ request, playwright, baseURL }) => {
  const ana = await playwright.request.newContext({ baseURL });
  try {
    const { serie, authorId, id } = await comentarioAjeno(request, ana);
    const hijo = await prisma.comment.create({
      data: { seriesId: serie.id, authorId, parentId: id, body: "respuesta" },
    });
    const reportar = async (commentId: string) =>
      (await request.post(`/api/comments/${commentId}/reports`, { data: { reason: "ABUSE" } })).status();

    expect(await reportar("no-existe")).toBe(404);
    await prisma.comment.update({ where: { id }, data: { status: "HIDDEN" } });
    expect(await reportar(id)).toBe(404);
    expect(await reportar(hijo.id)).toBe(404);
    await prisma.comment.update({ where: { id }, data: { status: "DELETED" } });
    expect(await reportar(id)).toBe(404);
    expect(await prisma.commentReport.count()).toBe(0);
  } finally {
    await ana.dispose();
  }
});

// `libre` es cuánto falta para que el Reporte más viejo salga de la ventana llena.
const repetir = (n: number, desde: number, paso: number) => Array.from({ length: n }, (_, i) => desde - i * paso);
for (const { ventana, ago, libre } of [
  { ventana: "hora", ago: repetir(10, 3000, 100), libre: 600 },
  { ventana: "día", ago: repetir(30, 80000, 2000), libre: 6400 },
]) {
  test(`pasar el límite de Reportes por ${ventana} devuelve 429 con Retry-After (#79)`, async ({ request, playwright, baseURL }) => {
    const ana = await playwright.request.newContext({ baseURL });
    try {
      const { serie, authorId, url } = await comentarioAjeno(request, ana);
      const reporterId = await idDe(BEA.email);
      for (const s of ago) {
        await prisma.comment.create({
          data: {
            seriesId: serie.id,
            authorId,
            body: "antes",
            reports: { create: { reporterId, reason: "SPAM", createdAt: new Date(Date.now() - s * 1000) } },
          },
        });
      }

      const response = await request.post(url, { data: { reason: "SPAM" } });
      expect(response.status()).toBe(429);
      expect(await response.json()).toEqual({ error: "RATE_LIMITED" });
      const espera = Number(response.headers()["retry-after"]);
      expect(espera).toBeGreaterThan(libre - 30);
      expect(espera).toBeLessThanOrEqual(libre);
      expect(await prisma.commentReport.count()).toBe(ago.length);
    } finally {
      await ana.dispose();
    }
  });
}

test("en la página de la Serie se reporta un Comentario ajeno y el repetido se avisa (#79)", async ({ page, playwright, baseURL }) => {
  const ana = await playwright.request.newContext({ baseURL });
  try {
    const { serie } = await comentarioAjeno(page.request, ana);
    await page.goto(`/series/${serie.slug}#comentarios`);
    const hilo = page.getByRole("region", { name: "Comentarios" });
    const dialogo = page.getByRole("dialog", { name: "Reportar Comentario" });

    await hilo.getByRole("button", { name: /^Más acciones/ }).click();
    await page.getByRole("menuitem", { name: "Reportar" }).click();
    await expect(dialogo.getByRole("button", { name: "Enviar Reporte" })).toBeDisabled();
    // El radio de HeroUI queda oculto bajo su control: se pulsa la etiqueta.
    await dialogo.getByText("Spam", { exact: true }).click();
    await dialogo.getByRole("textbox", { name: "Nota (opcional)" }).fill("enlaces");
    await dialogo.getByRole("button", { name: "Enviar Reporte" }).click();
    await expect(dialogo).toBeHidden();
    await expect(page.getByText("Reporte enviado")).toBeVisible();
    expect(await prisma.commentReport.findFirstOrThrow()).toMatchObject({ reason: "SPAM", note: "enlaces" });

    await hilo.getByRole("button", { name: /^Más acciones/ }).click();
    await page.getByRole("menuitem", { name: "Reportar" }).click();
    await dialogo.getByText("Abuso", { exact: true }).click();
    await dialogo.getByRole("button", { name: "Enviar Reporte" }).click();
    await expect(dialogo.getByRole("alert")).toContainText("Ya reportaste este Comentario");
  } finally {
    await ana.dispose();
  }
});

test("un Reporte que coincide con la eliminación no se crea (#79)", async ({ request, playwright, baseURL }) => {
  const ana = await playwright.request.newContext({ baseURL });
  try {
    const { id, url } = await comentarioAjeno(request, ana);
    let pending!: ReturnType<typeof request.post>;
    // La eliminación sigue sin confirmar mientras llega el Reporte.
    await prisma.$transaction(async (tx) => {
      await tx.comment.update({ where: { id }, data: { status: "DELETED", body: "" } });
      pending = request.post(url, { data: { reason: "SPAM" } });
      await new Promise((resolve) => setTimeout(resolve, 1000));
    });
    expect((await pending).status()).toBe(404);
    expect(await prisma.commentReport.count()).toBe(0);
  } finally {
    await ana.dispose();
  }
});
