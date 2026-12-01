import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { ORIGIN, signIn, signOut, verifiedUser } from "./support/auth";
import { seedSeries } from "./support/seed";

const PASSWORD = "contrasena-larga-123";

test("borrar con contraseña elimina user/session/account y cae el dominio; el contenido queda", async ({ request }) => {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  await verifiedUser(request, input);
  const user = await prisma.user.findUniqueOrThrow({ where: { email: input.email } });

  // Datos de dominio que deben caer en cascada.
  const series = await seedSeries();
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.seriesSource.create({ data: { seriesId: series.id, sourceId: source.id, externalId: "academia" } });
  const chapter = await prisma.chapter.create({
    data: { seriesId: series.id, sourceId: source.id, externalId: "capitulo-1", number: 1 },
  });
  await prisma.page.create({ data: { chapterId: chapter.id, position: 0, sourceUrl: "https://cdn.example/0.jpg" } });
  await prisma.follow.create({ data: { userId: user.id, seriesId: series.id } });
  await prisma.progress.create({ data: { userId: user.id, seriesId: series.id, chapterId: chapter.id, page: 3 } });
  await prisma.chapterRead.create({ data: { userId: user.id, chapterId: chapter.id } });
  const collection = await prisma.collection.create({ data: { userId: user.id, name: "Isekai" } });
  await prisma.collectionSeries.create({ data: { collectionId: collection.id, seriesId: series.id, position: 0 } });

  const deleted = await request.post("/api/auth/delete-user", {
    data: { password: PASSWORD },
    headers: ORIGIN,
  });
  expect(deleted.status()).toBe(200);
  expect((await deleted.json()).message).toBe("User deleted");

  expect(await prisma.user.count({ where: { id: user.id } })).toBe(0);
  expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
  expect(await prisma.account.count({ where: { userId: user.id } })).toBe(0);
  expect(await prisma.follow.count({ where: { userId: user.id } })).toBe(0);
  expect(await prisma.progress.count({ where: { userId: user.id } })).toBe(0);
  expect(await prisma.chapterRead.count({ where: { userId: user.id } })).toBe(0);
  expect(await prisma.collection.count({ where: { userId: user.id } })).toBe(0);
  expect(await prisma.collectionSeries.count({ where: { collectionId: collection.id } })).toBe(0);
  // El contenido compartido no se toca.
  expect(await prisma.series.count({ where: { id: series.id } })).toBe(1);
  expect(await prisma.chapter.count({ where: { id: chapter.id } })).toBe(1);
  expect(await prisma.page.count({ where: { chapterId: chapter.id } })).toBe(1);
  expect(await request.get("/api/auth/get-session").then((r) => r.json())).toBeNull();
});

test("borrar con contraseña incorrecta devuelve 400 INVALID_PASSWORD y no borra nada", async ({ request }) => {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  await verifiedUser(request, input);
  const response = await request.post("/api/auth/delete-user", {
    data: { password: "incorrecta-999" },
    headers: ORIGIN,
  });
  expect(response.status()).toBe(400);
  expect((await response.json()).code).toBe("INVALID_PASSWORD");
  expect(await prisma.user.count({ where: { email: input.email } })).toBe(1);
});

test("borrar sin sesión devuelve 401", async ({ request }) => {
  const response = await request.post("/api/auth/delete-user", {
    data: { password: PASSWORD },
    headers: ORIGIN,
  });
  expect(response.status()).toBe(401);
});

test("una cuenta solo OAuth con sesión vieja devuelve SESSION_EXPIRED; fresca borra", async ({ browser }) => {
  const a = await browser.newContext();
  try {
    const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
    await verifiedUser(a.request, input);
    expect((await signOut(a.request)).status()).toBe(200);
    expect((await signIn(a.request, { email: input.email, password: PASSWORD })).status()).toBe(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: input.email } });
    // Simula una cuenta solo OAuth: fuera la cuenta credential, dentro una de proveedor.
    await prisma.account.deleteMany({ where: { userId: user.id, providerId: "credential" } });
    await prisma.account.create({
      data: { id: "oauth-account-1", userId: user.id, providerId: "google", accountId: "google-ana" },
    });

    // Sesión de hace más de un día: freshAge (1 día) ya no la cubre.
    await prisma.session.updateMany({
      where: { userId: user.id },
      data: { createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) },
    });
    const stale = await a.request.post("/api/auth/delete-user", { data: {}, headers: ORIGIN });
    expect(stale.status()).toBe(400);
    expect((await stale.json()).code).toBe("SESSION_EXPIRED");
    expect(await prisma.user.count({ where: { id: user.id } })).toBe(1);

    // Sin cuenta credential el login con contraseña no procede (Better Auth
    // responde 403 CREDENTIAL_ACCOUNT_NOT_FOUND para una cuenta solo OAuth).
    // El contexto aún lleva la cookie de la sesión vieja: sin Origin el POST
    // responde 403 MISSING_OR_NULL_ORIGIN antes de mirar credenciales.
    // Sin cuenta credential el login con contraseña falla. Better Auth
    // responde 401 INVALID_EMAIL_OR_PASSWORD cuando no encuentra la cuenta
    // de credenciales (anti-enumeración).
    const login = await a.request.post("/api/auth/sign-in/email", {
      data: { email: input.email, password: PASSWORD },
      headers: ORIGIN,
    });
    expect(login.status()).toBe(401);
    // Simula volver a entrar por OAuth: la sesión vuelve a ser fresca.
    await prisma.session.updateMany({
      where: { userId: user.id },
      data: { createdAt: new Date() },
    });
    const fresh = await a.request.post("/api/auth/delete-user", { data: {}, headers: ORIGIN });
    expect(fresh.status()).toBe(200);
    expect(await prisma.user.count({ where: { id: user.id } })).toBe(0);
  } finally {
    await a.close();
  }
});
