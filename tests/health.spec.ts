import { expect, test } from "./support/db";

// #95: la comprobación de salud. El caso «base caída» lo cubre scripts/check-image.sh,
// que puede apagar su propio PostgreSQL.
test("salud responde bien sin sesión cuando la app y la base funcionan", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
});
