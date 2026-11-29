import { prisma } from "../src/lib/db";

import { expect, test } from "./support/db";
import { ORIGIN, lastEmailTo, linkFrom, signUp } from "./support/auth";

/**
 * OAuth con proveedor falso (#27). El arnés corre la app con
 * `OAUTH_PROVIDER=fake`: los callbacks usan el mismo camino real de Better
 * Auth (estado, PKCE, canje de código) contra un proveedor local que devuelve
 * el perfil que cada test pide por `/api/test/oauth`.
 */
interface FakeProfile {
  provider: "google" | "discord";
  sub: string;
  email: string | null;
  emailVerified: boolean;
  name?: string;
}

async function setFakeProfile(
  request: import("@playwright/test").APIRequestContext,
  profile: FakeProfile,
) {
  const response = await request.post("/api/test/oauth", { data: profile });
  expect(response.status()).toBe(200);
}

/** Inicia el login social y devuelve la URL del proveedor (sin seguirla). */
async function startSocial(
  request: import("@playwright/test").APIRequestContext,
  provider: "google" | "discord",
  callbackURL = "/",
) {
  const response = await request.post("/api/auth/sign-in/social", {
    data: { provider, callbackURL, errorCallbackURL: "/entrar", disableRedirect: true },
    headers: ORIGIN,
  });
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(typeof body.url).toBe("string");
  return new URL(body.url as string);
}

test("Google crea el Usuario con el email verificado por el proveedor", async ({ request }) => {
  await setFakeProfile(request, {
    provider: "google",
    sub: "google-ana-1",
    email: "ana@example.com",
    emailVerified: true,
    name: "Ana Google",
  });

  const authorize = await startSocial(request, "google");
  // El proveedor falso redirige al callback real con code+state.
  const callback = await request.get(authorize.href, { maxRedirects: 10 });
  expect(callback.status()).toBe(200);

  const user = await prisma.user.findUnique({ where: { email: "ana@example.com" } });
  expect(user?.emailVerified).toBe(true);
  expect(user?.username).toBeNull();
  expect(user?.name).toBe("Ana Google");
  const account = await prisma.account.findFirst({ where: { userId: user!.id } });
  expect(account?.providerId).toBe("google");
  expect(account?.accountId).toBe("google-ana-1");
});

test("Discord crea el Usuario con el email verificado por el proveedor", async ({ request }) => {
  await setFakeProfile(request, {
    provider: "discord",
    sub: "discord-ana-1",
    email: "ana@example.com",
    emailVerified: true,
    name: "Ana Discord",
  });

  const authorize = await startSocial(request, "discord");
  const callback = await request.get(authorize.href, { maxRedirects: 10 });
  expect(callback.status()).toBe(200);

  const user = await prisma.user.findUnique({ where: { email: "ana@example.com" } });
  expect(user?.emailVerified).toBe(true);
  expect(user?.username).toBeNull();
  expect(user?.name).toBe("Ana Discord");
  const account = await prisma.account.findFirst({ where: { userId: user!.id } });
  expect(account?.providerId).toBe("discord");
  expect(account?.accountId).toBe("discord-ana-1");
});

test("Discord sin email muestra error y no crea Usuario", async ({ request }) => {
  await setFakeProfile(request, {
    provider: "discord",
    sub: "discord-sin-email-1",
    email: null,
    emailVerified: false,
    name: "Solo Teléfono",
  });

  const authorize = await startSocial(request, "discord");
  // authorize (302) → callback real (302) → /entrar?error=...: un salto por vez,
  // porque cada state es de un solo uso y no se puede repetir el authorize.
  const toCallback = await request.get(authorize.href, { maxRedirects: 0 });
  expect(toCallback.status()).toBe(302);
  const callbackURL = new URL(toCallback.headers()["location"], authorize.origin);
  const callback = await request.get(callbackURL.href, { maxRedirects: 0 });
  expect(callback.status()).toBe(302);
  expect(callback.headers()["location"]).toContain("error=email_not_found");
  expect(await prisma.user.count()).toBe(0);
});

/** Registra por email+contraseña y deja el Usuario sin verificar (auth.md). */
async function unverifiedLocalUser(request: import("@playwright/test").APIRequestContext) {
  const created = await signUp(request, {
    email: "ana@example.com",
    password: "contrasena-larga-123",
    username: "ana_lectora",
  });
  expect(created.status()).toBe(200);
}

test("con el email local verificado, Google vincula la cuenta existente", async ({ request }) => {
  await unverifiedLocalUser(request);
  // El enlace real del emisor falso verifica el email local.
  const url = linkFrom(await lastEmailTo(request, "ana@example.com"));
  expect((await request.get(url)).status()).toBe(200);

  await setFakeProfile(request, {
    provider: "google",
    sub: "google-ana-vinculo",
    email: "ana@example.com",
    emailVerified: true,
    name: "Ana Google",
  });
  const authorize = await startSocial(request, "google");
  expect((await request.get(authorize.href, { maxRedirects: 10 })).status()).toBe(200);

  // Un solo Usuario, con las dos identidades: credential + google.
  expect(await prisma.user.count()).toBe(1);
  const user = await prisma.user.findUnique({ where: { email: "ana@example.com" } });
  expect(user?.username).toBe("ana_lectora");
  const providers = await prisma.account.findMany({
    where: { userId: user!.id },
    select: { providerId: true },
  });
  expect(providers.map((a) => a.providerId).sort()).toEqual(["credential", "google"]);
});

test("sin verificar el email local no vincula: responde error y no añade la cuenta", async ({ request }) => {
  await unverifiedLocalUser(request);

  await setFakeProfile(request, {
    provider: "google",
    sub: "google-ana-sin-verificar",
    email: "ana@example.com",
    emailVerified: true,
    name: "Ana Google",
  });
  const authorize = await startSocial(request, "google");
  const toCallback = await request.get(authorize.href, { maxRedirects: 0 });
  const callbackURL = new URL(toCallback.headers()["location"], authorize.origin);
  const callback = await request.get(callbackURL.href, { maxRedirects: 0 });
  expect(callback.status()).toBe(302);
  expect(callback.headers()["location"]).toContain("error=account_not_linked");

  // El Usuario sigue siendo solo el local, sin identidad de Google.
  expect(await prisma.user.count()).toBe(1);
  const accounts = await prisma.account.findMany({ select: { providerId: true } });
  expect(accounts.map((a) => a.providerId)).toEqual(["credential"]);
});

test("un Usuario de OAuth elige username una vez y después es inmutable", async ({ request }) => {
  await setFakeProfile(request, {
    provider: "google",
    sub: "google-ana-username",
    email: "ana@example.com",
    emailVerified: true,
    name: "Ana Google",
  });
  const authorize = await startSocial(request, "google");
  expect((await request.get(authorize.href, { maxRedirects: 10 })).status()).toBe(200);

  // Sin username puede usar la app: la sesión existe.
  const session = await request.get("/api/auth/get-session");
  expect(session.status()).toBe(200);
  expect((await session.json()).user.username ?? null).toBeNull();

  const chosen = await request.post("/api/auth/update-user", {
    data: { username: "ana_oauth" },
    headers: ORIGIN,
  });
  expect(chosen.status()).toBe(200);
  const user = await prisma.user.findUnique({ where: { email: "ana@example.com" } });
  expect(user?.username).toBe("ana_oauth");

  // Inmutable: cambiarlo responde error y la base no cambia.
  const again = await request.post("/api/auth/update-user", {
    data: { username: "otro_nombre" },
    headers: ORIGIN,
  });
  expect(again.status()).toBe(400);
  expect((await again.json()).code).toBe("USERNAME_IS_IMMUTABLE");
  const after = await prisma.user.findUnique({ where: { email: "ana@example.com" } });
  expect(after?.username).toBe("ana_oauth");
});

test("con el email del proveedor sin verificar no vincula aunque el local esté verificado", async ({ request }) => {
  await unverifiedLocalUser(request);
  const url = linkFrom(await lastEmailTo(request, "ana@example.com"));
  expect((await request.get(url)).status()).toBe(200);

  await setFakeProfile(request, {
    provider: "google",
    sub: "google-ana-proveedor-sin-verificar",
    email: "ana@example.com",
    emailVerified: false,
    name: "Ana Google",
  });
  const authorize = await startSocial(request, "google");
  const toCallback = await request.get(authorize.href, { maxRedirects: 0 });
  const callbackURL = new URL(toCallback.headers()["location"], authorize.origin);
  const callback = await request.get(callbackURL.href, { maxRedirects: 0 });
  expect(callback.status()).toBe(302);
  expect(callback.headers()["location"]).toContain("error=account_not_linked");

  expect(await prisma.user.count()).toBe(1);
  const accounts = await prisma.account.findMany({ select: { providerId: true } });
  expect(accounts.map((a) => a.providerId)).toEqual(["credential"]);
});
