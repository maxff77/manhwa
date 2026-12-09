import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { verifiedUser } from "./support/auth";

const URL = "/api/push/subscriptions";
const PASSWORD = "contrasena-larga-123";

const subscription = {
  endpoint: "https://push.example/dispositivo-ana",
  keys: { p256dh: "clave-publica", auth: "secreto-auth" },
};

async function usuaria(request: Parameters<typeof verifiedUser>[0]) {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  await verifiedUser(request, input);
  return prisma.user.findUniqueOrThrow({ where: { email: input.email } });
}

test("POST registra la suscripción del dispositivo para la Usuaria con sesión", async ({ request }) => {
  const user = await usuaria(request);

  const response = await request.post(URL, { data: subscription });

  expect(response.status()).toBe(204);
  const row = await prisma.pushSubscription.findUniqueOrThrow({
    where: { endpoint: subscription.endpoint },
  });
  expect(row.userId).toBe(user.id);
  expect(row.p256dh).toBe(subscription.keys.p256dh);
  expect(row.auth).toBe(subscription.keys.auth);
});

test("el mismo endpoint cambia de Usuaria al iniciar otra sesión: upsert, no duplicado", async ({ request, browser }) => {
  const primera = await usuaria(request);
  expect((await request.post(URL, { data: subscription })).status()).toBe(204);

  // Otro dispositivo/sesión: el navegador reutiliza el mismo endpoint push.
  const otro = await browser.newContext();
  try {
    const input = { email: "bea@example.com", password: PASSWORD, username: "bea_lectora" };
    await verifiedUser(otro.request, input);
    const segunda = await prisma.user.findUniqueOrThrow({ where: { email: input.email } });
    expect((await otro.request.post(URL, { data: subscription })).status()).toBe(204);

    const rows = await prisma.pushSubscription.findMany({ where: { endpoint: subscription.endpoint } });
    expect(rows).toHaveLength(1);
    expect(rows[0].userId).toBe(segunda.id);
    expect(rows[0].userId).not.toBe(primera.id);
  } finally {
    await otro.close();
  }
});

test("DELETE borra la suscripción y repetirlo sigue en 204", async ({ request }) => {
  await usuaria(request);
  await request.post(URL, { data: subscription });

  for (let i = 0; i < 2; i++) {
    const response = await request.delete(URL, { data: { endpoint: subscription.endpoint } });
    expect(response.status()).toBe(204);
  }
  expect(await prisma.pushSubscription.count()).toBe(0);
});

test("DELETE no borra la suscripción de otra Usuaria", async ({ request, browser }) => {
  await usuaria(request);
  await request.post(URL, { data: subscription });

  const otro = await browser.newContext();
  try {
    await verifiedUser(otro.request, { email: "bea@example.com", password: PASSWORD, username: "bea_lectora" });
    expect((await otro.request.delete(URL, { data: { endpoint: subscription.endpoint } })).status()).toBe(204);
    expect(await prisma.pushSubscription.count({ where: { endpoint: subscription.endpoint } })).toBe(1);
  } finally {
    await otro.close();
  }
});

test("sin sesión POST y DELETE responden 401 JSON", async ({ browser }) => {
  const anon = await browser.newContext();
  try {
    for (const response of [
      await anon.request.post(URL, { data: subscription }),
      await anon.request.delete(URL, { data: { endpoint: subscription.endpoint } }),
    ]) {
      expect(response.status()).toBe(401);
      expect((await response.json()).error).toBeTruthy();
    }
    expect(await prisma.pushSubscription.count()).toBe(0);
  } finally {
    await anon.close();
  }
});

test("la clave pública VAPID se sirve en tiempo de ejecución, sin sesión y sin la privada", async ({ browser }) => {
  // El cliente la pide al servidor: un `NEXT_PUBLIC_*` se hornea al construir
  // y un build sin la clave dejaba al navegador con «no-key» para siempre.
  const anon = await browser.newContext();
  try {
    const response = await anon.request.get("/api/push/vapid");
    expect(response.status()).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    // La pública del arnés (playwright.config.ts), no una vacía.
    expect(body.publicKey).toBe(
      "BFuv9bHD-ZhHGE0YHZLu9ONXXi1bbykinQDSn5eiUIXxRQ8F9bYWTppFXVt_yaGgq1Cgcc23WNggPNoz7fC3mPQ",
    );
    // Solo la pública: la privada nunca sale del servidor.
    expect(Object.keys(body)).toEqual(["publicKey"]);
    expect(JSON.stringify(body)).not.toContain("DBVZam_TT6cAjFXe76xaBlTfPmTyKjO9pVUNcsxn5ns");
  } finally {
    await anon.close();
  }
});

test("una suscripción sin endpoint https o sin claves responde 400 y no guarda nada", async ({ request }) => {
  await usuaria(request);
  for (const data of [
    { ...subscription, endpoint: "http://push.example/inseguro" },
    { endpoint: subscription.endpoint },
    { endpoint: subscription.endpoint, keys: { p256dh: "solo-una" } },
  ]) {
    const response = await request.post(URL, { data });
    expect(response.status()).toBe(400);
    expect((await response.json()).error).toBeTruthy();
  }
  expect(await prisma.pushSubscription.count()).toBe(0);
});
