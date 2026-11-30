import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { ORIGIN, lastEmailTo, linkFrom, signIn, signOut, verifiedUser } from "./support/auth";

const PASSWORD = "contrasena-larga-123";
const NUEVA = "contrasena-nueva-456";

test("el reset cambia la contraseña y revoca todas las sesiones", async ({ browser }) => {
  const a = await browser.newContext();
  const b = await browser.newContext();
  try {
    const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
    await verifiedUser(a.request, input);
    expect((await signOut(a.request)).status()).toBe(200);
    expect((await signIn(a.request, { email: input.email, password: PASSWORD })).status()).toBe(200);
    expect((await signIn(b.request, { email: input.email, password: PASSWORD })).status()).toBe(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: input.email } });
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(2);

    const asked = await a.request.post("/api/auth/request-password-reset", {
      data: { email: input.email, redirectTo: "/restablecer" },
      headers: ORIGIN,
    });
    expect(asked.status()).toBe(200);

    // El enlace del email pasa por el callback de Better Auth y llega a la
    // página con ?token=...; no se fabrica ningún token.
    const url = linkFrom(await lastEmailTo(a.request, input.email));
    const landing = await a.request.get(url, { maxRedirects: 0 });
    expect(landing.status()).toBe(302);
    const location = landing.headers()["location"];
    expect(location).toContain("/restablecer");
    const token = new URL(location, "http://127.0.0.1:3100").searchParams.get("token");
    expect(token).toBeTruthy();

    const reset = await a.request.post("/api/auth/reset-password", {
      data: { newPassword: NUEVA, token },
      headers: ORIGIN,
    });
    expect(reset.status()).toBe(200);

    // Las dos sesiones caen en la misma transacción que el cambio.
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
    expect(await a.request.get("/api/auth/get-session").then((r) => r.json())).toBeNull();
    expect(await b.request.get("/api/auth/get-session").then((r) => r.json())).toBeNull();

    expect((await signIn(a.request, { email: input.email, password: PASSWORD })).status()).toBe(401);
    expect((await signIn(a.request, { email: input.email, password: NUEVA })).status()).toBe(200);
  } finally {
    await a.close();
    await b.close();
  }
});

test("el token de reset caduca a la hora y es de un solo uso", async ({ request }) => {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  await verifiedUser(request, input);
  expect(
    (await request.post("/api/auth/request-password-reset", {
      data: { email: input.email, redirectTo: "/restablecer" },
      headers: ORIGIN,
    })).status(),
  ).toBe(200);

  const row = await prisma.verification.findFirstOrThrow({
    where: { identifier: { startsWith: "reset-password:" } },
  });
  const vida = row.expiresAt.getTime() - row.createdAt.getTime();
  expect(vida).toBeGreaterThan(59 * 60 * 1000);
  expect(vida).toBeLessThanOrEqual(60 * 60 * 1000);

  const token = row.identifier.replace("reset-password:", "");
  expect((await request.post("/api/auth/reset-password", { data: { newPassword: NUEVA, token }, headers: ORIGIN })).status()).toBe(200);
  const reuse = await request.post("/api/auth/reset-password", { data: { newPassword: "otra-mas-789", token }, headers: ORIGIN });
  expect(reuse.status()).toBe(400);
  expect((await reuse.json()).code).toBe("INVALID_TOKEN");
});
