import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { ORIGIN, verifiedUser } from "./support/auth";
import { seedSeries } from "./support/seed";

const ANA = { email: "ana@example.com", password: "contrasena-larga-123", username: "ana_lectora", name: "Ana Privada" };
const BETO = { email: "beto@example.com", password: "contrasena-larga-123", username: "beto_lector", name: "Beto Privado" };

test("una Respuesta notifica al autor del Comentario padre (#77)", async ({ request, playwright, baseURL }) => {
  const serie = await seedSeries();
  const beto = await playwright.request.newContext({ baseURL });
  try {
    await verifiedUser(request, ANA);
    await verifiedUser(beto, BETO);
    const parent = await (await request.post(`/api/series/${serie.id}/comments`, { data: { body: "hola" } })).json();
    const reply = await (await beto.post(`/api/comments/${parent.id}/replies`, { data: { body: "qué tal" } })).json();

    const list = await (await request.get("/api/notifications")).json();
    expect(list).toMatchObject({ unreadCount: 1, nextCursor: null });
    expect(list.items).toEqual([
      {
        id: expect.any(String),
        type: "REPLY",
        createdAt: expect.any(String),
        readAt: null,
        url: `/series/${serie.slug}#comentario-${reply.id}`,
        actor: { username: "beto_lector", image: null },
        excerpt: "qué tal",
      },
    ]);
  } finally {
    await beto.dispose();
  }
});

test("no hay aviso propio ni por Reacciones; se marca leída y se omiten las de ramas ocultas o eliminadas (#77)", async ({ request, playwright, baseURL }) => {
  const serie = await seedSeries();
  const beto = await playwright.request.newContext({ baseURL });
  const anon = await playwright.request.newContext({ baseURL });
  try {
    await verifiedUser(request, ANA);
    await verifiedUser(beto, BETO);
    // Fuera de la ventana del límite de frecuencia (#72).
    const age = () => prisma.comment.updateMany({ data: { createdAt: new Date("2026-01-01") } });
    const post = async (who: typeof request, url: string, body: string) => {
      await age();
      const res = await who.post(url, { data: { body } });
      expect(res.status()).toBe(201);
      return (await res.json()).id as string;
    };
    const list = async (who: typeof request) => (await who.get("/api/notifications")).json();

    const root = await post(request, `/api/series/${serie.id}/comments`, "raíz");
    await post(request, `/api/comments/${root}/replies`, "a mí misma");
    expect((await beto.put(`/api/comments/${root}/reaction`, { data: { type: "LOVE" } })).status()).toBe(200);
    expect(await list(request)).toMatchObject({ items: [], unreadCount: 0 });

    const first = await post(beto, `/api/comments/${root}/replies`, "uno >!secreto!<");
    const mine = await post(request, `/api/comments/${first}/replies`, "dos");
    await post(beto, `/api/comments/${mine}/replies`, "tres");

    const before = await list(request);
    expect(before.unreadCount).toBe(2);
    expect(before.items.map((n: { excerpt: string }) => n.excerpt)).toEqual(["tres", "uno [spoiler]"]);

    const url = `/api/notifications/${before.items[0].id}`;
    expect((await anon.get("/api/notifications")).status()).toBe(401);
    expect((await anon.patch(url)).status()).toBe(401);
    expect((await beto.patch(url, { headers: ORIGIN })).status()).toBe(404);
    expect((await request.patch(url, { headers: ORIGIN })).status()).toBe(204);
    expect((await list(request)).unreadCount).toBe(1);
    expect((await request.post("/api/notifications/read-all", { headers: ORIGIN })).status()).toBe(204);
    expect((await list(request)).unreadCount).toBe(0);

    // Ancestro oculto: se va «tres» (cuelga de «uno»); «uno» también.
    await prisma.comment.update({ where: { id: first }, data: { status: "HIDDEN" } });
    expect((await list(request)).items).toEqual([]);
    await prisma.comment.update({ where: { id: first }, data: { status: "DELETED" } });
    // Ancestro eliminado no estorba; el propio eliminado no se lista.
    expect((await list(request)).items.map((n: { excerpt: string }) => n.excerpt)).toEqual(["tres"]);
  } finally {
    await beto.dispose();
    await anon.dispose();
  }
});

test("la campana lleva a la Respuesta sin contar como lectura y marca todas (#77)", async ({ page, playwright, baseURL }) => {
  const serie = await seedSeries();
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  const chapter = await prisma.chapter.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "capitulo-1", number: 1 },
  });
  await prisma.seriesSource.create({ data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" } });
  await prisma.page.createMany({
    data: [0, 1, 2, 3, 4].map((position) => ({ chapterId: chapter.id, position, sourceUrl: `http://127.0.0.1:9/${position}.png` })),
  });
  const beto = await playwright.request.newContext({ baseURL });
  try {
    await verifiedUser(page.request, ANA);
    await verifiedUser(beto, BETO);
    const ana = await prisma.user.findUniqueOrThrow({ where: { email: ANA.email } });
    const thread = { seriesId: serie.id, chapterId: chapter.id };
    const root = await prisma.comment.create({ data: { ...thread, authorId: ana.id, body: "raíz" } });
    // Dos Respuestas más viejas: la de Beto queda fuera de la vista previa.
    for (const body of ["vieja 1", "vieja 2"]) {
      await prisma.comment.create({ data: { ...thread, parentId: root.id, body, createdAt: new Date("2026-01-01") } });
    }

    await page.goto("/");
    const bell = page.getByRole("button", { name: /^Notificaciones/ });
    await expect(bell).toHaveAccessibleName("Notificaciones");
    const height = (await page.locator("header").boundingBox())!.height;

    const res = await beto.post(`/api/comments/${root.id}/replies`, { data: { body: "respuesta de Beto" } });
    const reply = await res.json();
    await page.reload();
    await expect(bell).toHaveAccessibleName("Notificaciones, 1 sin leer");
    expect((await page.locator("header").boundingBox())!.height).toBe(height);

    await bell.click();
    await page.getByRole("button", { name: /respuesta de Beto/ }).click();
    await expect(page).toHaveURL(`/series/${serie.slug}/capitulo/capitulo-1#comentario-${reply.id}`);
    await expect(page.locator(`#comentario-${reply.id}`)).toBeInViewport();
    await expect.poll(() => prisma.notification.count({ where: { readAt: null } })).toBe(0);
    // Saltar al Hilo no es leer: ni Leído ni Progreso.
    await page.mouse.wheel(0, 50);
    await page.waitForTimeout(500);
    expect(await prisma.chapterRead.count()).toBe(0);
    expect(await prisma.progress.count()).toBe(0);
    // Volver al Hilo quita el permalink; subir y leer de nuevo sí guarda Progreso.
    await page.getByRole("button", { name: "Volver al Hilo completo" }).click();
    await expect(page).toHaveURL(`/series/${serie.slug}/capitulo/capitulo-1`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    await page.locator("main figure").nth(2).evaluate((el: HTMLElement) => window.scrollTo(0, el.offsetTop + 1));
    await expect.poll(() => prisma.progress.count()).toBe(1);

    await prisma.notification.updateMany({ data: { readAt: null } });
    await page.goto("/");
    await bell.click();
    await page.getByRole("button", { name: "Marcar todas como leídas" }).click();
    await expect(bell).toHaveAccessibleName("Notificaciones");
  } finally {
    await beto.dispose();
  }
});
