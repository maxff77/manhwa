import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { ORIGIN, lastEmailTo, linkFrom, signIn, signOut, signUp } from "./support/auth";

const PASSWORD = "contrasena-larga-123";

test("«cerrar todas las sesiones» invalida también la actual", async ({ browser }) => {
  const a = await browser.newContext();
  const b = await browser.newContext();
  try {
    const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
    expect((await signUp(a.request, input)).status()).toBe(200);
    const url = linkFrom(await lastEmailTo(a.request, input.email));
    expect((await a.request.get(url)).status()).toBe(200);
    expect((await signOut(a.request)).status()).toBe(200);
    expect((await signIn(a.request, { email: input.email, password: PASSWORD })).status()).toBe(200);
    expect((await signIn(b.request, { email: input.email, password: PASSWORD })).status()).toBe(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: input.email } });
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(2);

    const revoked = await a.request.post("/api/auth/revoke-sessions", {
      data: {},
      headers: ORIGIN,
    });
    expect(revoked.status()).toBe(200);
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
    // Sin cookieCache la revocación es inmediata en los dos dispositivos.
    expect(await a.request.get("/api/auth/get-session").then((r) => r.json())).toBeNull();
    expect(await b.request.get("/api/auth/get-session").then((r) => r.json())).toBeNull();
  } finally {
    await a.close();
    await b.close();
  }
});
