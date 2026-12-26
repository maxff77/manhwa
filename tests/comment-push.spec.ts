import type { APIRequestContext } from "@playwright/test";

import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { verifiedUser } from "./support/auth";
import { seedSeries } from "./support/seed";

const ANA = { email: "ana@example.com", password: "contrasena-larga-123", username: "ana_lectora", name: "Ana Privada" };
const BETO = { email: "beto@example.com", password: "contrasena-larga-123", username: "beto_lector", name: "Beto Privado" };

const ENDPOINT = "https://push.example/ana";

/** Publica fuera de la ventana del límite de frecuencia (#72). */
async function post(who: APIRequestContext, url: string, body: string) {
  await prisma.comment.updateMany({ data: { createdAt: new Date("2026-01-01") } });
  const res = await who.post(url, { data: { body } });
  expect(res.status()).toBe(201);
  return res.json();
}

const pushes = async (who: APIRequestContext) => (await (await who.get("/api/test/pushes")).json()).pushes;

test("el push de Respuestas y Menciones está apagado hasta activarlo; las Reacciones no envían (#83)", async ({ request, playwright, baseURL }) => {
  const serie = await seedSeries();
  const thread = `/api/series/${serie.id}/comments`;
  const beto = await playwright.request.newContext({ baseURL });
  const anon = await playwright.request.newContext({ baseURL });
  try {
    await verifiedUser(request, ANA);
    await verifiedUser(beto, BETO);
    const subscribed = await request.post("/api/push/subscriptions", {
      data: { endpoint: ENDPOINT, keys: { p256dh: "clave", auth: "secreto" } },
    });
    expect(subscribed.status()).toBe(204);

    // Solo el primer Comentario trae la oferta.
    const root = await post(request, thread, "raíz");
    expect(root.offerPush).toBe(true);
    expect((await post(request, thread, "segunda")).offerPush).toBeUndefined();

    await post(beto, `/api/comments/${root.id}/replies`, "sin activar");

    expect((await anon.put("/api/push/comments", { data: { enabled: true } })).status()).toBe(401);
    expect((await request.put("/api/push/comments", { data: { enabled: "sí" } })).status()).toBe(400);
    expect((await request.put("/api/push/comments", { data: { enabled: true } })).status()).toBe(204);

    expect((await beto.put(`/api/comments/${root.id}/reaction`, { data: { type: "LOVE" } })).status()).toBe(200);
    const reply = await post(beto, `/api/comments/${root.id}/replies`, "mira >!secreto!<");
    await expect.poll(() => pushes(request)).toEqual([
      {
        endpoint: ENDPOINT,
        payload: {
          title: "@beto_lector te respondió",
          body: "Toca para leerlo en Suki.",
          url: `/series/${serie.slug}#comentario-${reply.id}`,
          tag: `c-${reply.id}`,
        },
      },
    ]);

    const mention = await post(beto, thread, "hola @ana_lectora");
    await expect.poll(async () => (await pushes(request)).length).toBe(2);
    expect((await pushes(request))[1].payload).toMatchObject({
      title: "@beto_lector te mencionó",
      url: `/series/${serie.slug}#comentario-${mention.id}`,
    });

    expect((await request.put("/api/push/comments", { data: { enabled: false } })).status()).toBe(204);
    await post(beto, thread, "otra vez @ana_lectora");
    expect(await pushes(request)).toHaveLength(2);
  } finally {
    await beto.dispose();
    await anon.dispose();
  }
});

test("tras el primer Comentario se ofrece el push una sola vez y Ajustes lo apaga (#83)", async ({ page }) => {
  const serie = await seedSeries();
  await verifiedUser(page.request, ANA);
  // El arnés bloquea los SW y Chromium headless no tiene servicio push real:
  // se sustituyen permiso y suscripción (como en follow.spec.ts).
  await page.addInitScript((endpoint) => {
    Object.defineProperty(Notification, "permission", { configurable: true, get: () => "granted" });
    Object.defineProperty(navigator.serviceWorker, "getRegistration", {
      configurable: true,
      value: async () => ({
        active: { state: "activated" },
        pushManager: {
          getSubscription: async () => ({ toJSON: () => ({ endpoint, keys: { p256dh: "clave", auth: "secreto" } }) }),
        },
      }),
    });
  }, ENDPOINT);

  await page.goto("/ajustes");
  const toggle = page.getByRole("switch", { name: "Push de Respuestas y Menciones" });
  await expect(toggle).not.toBeChecked();

  await page.goto(`/series/${serie.slug}#comentarios`);
  await page.getByRole("textbox", { name: "Tu Comentario" }).fill("primero");
  await page.getByRole("button", { name: "Publicar" }).click();
  await page.getByRole("button", { name: "Activar", exact: true }).click();
  await expect(page.getByText("Recibirás un push de tus Respuestas y Menciones.")).toBeVisible();
  expect(await prisma.pushSubscription.count({ where: { endpoint: ENDPOINT } })).toBe(1);

  await page.goto("/ajustes");
  await expect(toggle).toBeChecked();
  await toggle.click({ force: true });
  await expect(toggle).not.toBeChecked();
  await page.reload();
  await expect(toggle).not.toBeChecked();
});
