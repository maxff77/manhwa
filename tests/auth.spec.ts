import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { ORIGIN, lastEmailTo, linkFrom, readEmails, signIn, signOut, signUp, verifiedUser } from "./support/auth";

const PASSWORD = "contrasena-larga-123";

test("el registro sin nombre guarda la parte local del email", async ({ request }) => {
  const response = await signUp(request, {
    email: "ana@example.com",
    password: PASSWORD,
    username: "ana_lectora",
  });

  expect(response.status()).toBe(200);
  const user = await prisma.user.findUnique({ where: { email: "ana@example.com" } });
  expect(user?.name).toBe("ana");
  expect(user?.username).toBe("ana_lectora");
  expect(user?.emailVerified).toBe(false);
});

test("el registro con email duplicado devuelve 409", async ({ request }) => {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  expect((await signUp(request, input)).status()).toBe(200);

  const duplicate = await signUp(request, { ...input, username: "otra_ana" });
  expect(duplicate.status()).toBe(409);
});

test("el registro con username duplicado devuelve 409", async ({ request }) => {
  expect(
    (await signUp(request, { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" })).status(),
  ).toBe(200);

  const duplicate = await signUp(request, {
    email: "otra@example.com",
    password: PASSWORD,
    username: "ANA_LECTORA",
  });
  expect(duplicate.status()).toBe(409);
});

test("el registro con username reservado devuelve 400", async ({ request }) => {
  const response = await signUp(request, {
    email: "ana@example.com",
    password: PASSWORD,
    username: "Admin",
  });
  expect(response.status()).toBe(400);
  expect((await response.json()).code).toBe("INVALID_USERNAME");
});

test("sin verificar, el login devuelve 403 EMAIL_NOT_VERIFIED", async ({ request }) => {
  expect(
    (await signUp(request, { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" })).status(),
  ).toBe(200);

  const response = await signIn(request, { email: "ana@example.com", password: PASSWORD });
  expect(response.status()).toBe(403);
  expect((await response.json()).code).toBe("EMAIL_NOT_VERIFIED");
  // sendOnSignIn reenvía el enlace en cada intento fallido.
  const emails = await readEmails(request);
  expect(emails.filter((e) => e.to === "ana@example.com").length).toBe(2);
});

test("abrir el enlace de verificación inicia sesión y vuelve a la página de origen", async ({ request }) => {
  const created = await signUp(request, {
    email: "ana@example.com",
    password: PASSWORD,
    username: "ana_lectora",
    callbackURL: "/series/academia-de-la-ascension",
  });
  expect(created.status()).toBe(200);

  const url = linkFrom(await lastEmailTo(request, "ana@example.com"));
  const verified = await request.get(url, { maxRedirects: 0 });
  expect(verified.status()).toBe(302);
  expect(verified.headers()["location"]).toBe("/series/academia-de-la-ascension");

  const user = await prisma.user.findUnique({ where: { email: "ana@example.com" } });
  expect(user?.emailVerified).toBe(true);

  // autoSignInAfterVerification deja la cookie de sesión en este dispositivo.
  const session = await request.get("/api/auth/get-session");
  expect(session.status()).toBe(200);
  expect((await session.json())?.user?.email).toBe("ana@example.com");
});

test("el login verificado crea sesión y el logout la revoca", async ({ request }) => {
  await verifiedUser(request, {
    email: "ana@example.com",
    password: PASSWORD,
    username: "ana_lectora",
  });
  // El contexto de `request` ya tiene sesión tras verificar; se cierra primero.
  expect((await signOut(request)).status()).toBe(200);

  const response = await signIn(request, { email: "ana@example.com", password: PASSWORD });
  expect(response.status()).toBe(200);
  const token = (await response.json()).token as string;
  expect(token).toBeTruthy();
  expect(await prisma.session.count({ where: { token } })).toBe(1);

  const cookie = response.headers()["set-cookie"];
  expect(cookie).toContain("HttpOnly");
  expect(cookie).toContain("SameSite=Lax");
  expect(cookie).toContain("Path=/");

  expect((await signOut(request)).status()).toBe(200);
  expect(await prisma.session.count({ where: { token } })).toBe(0);
  expect(await request.get("/api/auth/get-session").then((r) => r.json())).toBeNull();
});

test("«cerrar las demás sesiones» revoca las otras y conserva la actual", async ({ browser }) => {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };

  // Dos dispositivos: dos contextos de navegador con sus propias cookies.
  const a = await browser.newContext();
  const b = await browser.newContext();
  try {
    const created = await signUp(a.request, input);
    expect(created.status()).toBe(200);
    const url = linkFrom(await lastEmailTo(a.request, input.email));
    expect((await a.request.get(url)).status()).toBe(200);
    expect((await signOut(a.request)).status()).toBe(200);

    const loginA = await signIn(a.request, { email: input.email, password: PASSWORD });
    expect(loginA.status()).toBe(200);
    const tokenA = (await loginA.json()).token as string;

    const loginB = await signIn(b.request, { email: input.email, password: PASSWORD });
    expect(loginB.status()).toBe(200);
    const tokenB = (await loginB.json()).token as string;
    expect(tokenA).not.toBe(tokenB);
    expect(await prisma.session.count({ where: { userId: (await prisma.user.findUniqueOrThrow({ where: { email: input.email } })).id } })).toBe(2);

    const revoked = await a.request.post("/api/auth/revoke-other-sessions", {
      data: {},
      headers: ORIGIN,
    });
    expect(revoked.status()).toBe(200);

    expect(await prisma.session.count({ where: { token: tokenA } })).toBe(1);
    expect(await prisma.session.count({ where: { token: tokenB } })).toBe(0);

    // El dispositivo B pierde la sesión de inmediato: cookieCache está apagado.
    expect(await b.request.get("/api/auth/get-session").then((r) => r.json())).toBeNull();
    expect((await a.request.get("/api/auth/get-session").then((r) => r.json()))?.user?.email).toBe(input.email);
  } finally {
    await a.close();
    await b.close();
  }
});

test("el rate limit del registro devuelve 429 en el cuarto intento", async ({ request }) => {
  const statuses: number[] = [];
  for (let i = 1; i <= 4; i += 1) {
    const response = await signUp(request, {
      email: `lectora${i}@example.com`,
      password: PASSWORD,
      username: `lectora_${i}`,
    });
    statuses.push(response.status());
  }
  expect(statuses).toEqual([200, 200, 200, 429]);
});

test("el rate limit del login devuelve 429 en el sexto intento", async ({ request }) => {
  await verifiedUser(request, {
    email: "ana@example.com",
    password: PASSWORD,
    username: "ana_lectora",
  });
  expect((await signOut(request)).status()).toBe(200);

  const statuses: number[] = [];
  for (let i = 1; i <= 6; i += 1) {
    const response = await signIn(request, { email: "ana@example.com", password: PASSWORD });
    statuses.push(response.status());
    // Cada login correcto crea una sesión nueva; se cierra para no acumularlas.
    if (response.status() === 200) await signOut(request);
  }
  expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
});

test("el rate limit del reenvío devuelve 429 en el cuarto intento", async ({ request }) => {
  expect(
    (await signUp(request, { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" })).status(),
  ).toBe(200);

  const statuses: number[] = [];
  for (let i = 1; i <= 4; i += 1) {
    const response = await request.post("/api/auth/send-verification-email", {
      data: { email: "ana@example.com" },
    });
    statuses.push(response.status());
  }
  expect(statuses).toEqual([200, 200, 200, 429]);
});

test("el rate limit del reset devuelve 429 en el cuarto intento", async ({ request }) => {
  await verifiedUser(request, {
    email: "ana@example.com",
    password: PASSWORD,
    username: "ana_lectora",
  });

  const statuses: number[] = [];
  for (let i = 1; i <= 4; i += 1) {
    const response = await request.post("/api/auth/request-password-reset", {
      data: { email: "ana@example.com", redirectTo: "/restablecer" },
      headers: ORIGIN,
    });
    statuses.push(response.status());
  }
  expect(statuses).toEqual([200, 200, 200, 429]);
});

test("pedir el reset de un email inexistente responde igual que si existiera", async ({ request }) => {
  // auth.md: la UI responde igual exista o no la cuenta, para no enumerar emails.
  const unknown = await request.post("/api/auth/request-password-reset", {
    data: { email: "nadie@example.com", redirectTo: "/restablecer" },
    headers: ORIGIN,
  });
  expect(unknown.status()).toBe(200);
  expect((await unknown.json()).status).toBe(true);

  // Y no sale ningún email a esa dirección.
  const emails = await readEmails(request);
  expect(emails.filter((e) => e.to === "nadie@example.com")).toHaveLength(0);
});
