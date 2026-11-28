import { expect, test } from "./support/db";
import { seedSeries } from "./support/seed";

test("leer el Catálogo es público", async ({ request }) => {
  await seedSeries();
  const response = await request.get("/api/series");
  expect(response.status()).toBe(200);
});

test("Seguir sin sesión devuelve 401 JSON", async ({ request }) => {
  const serie = await seedSeries();
  // La ruta es [slug], no [id] (convención de Next junto a /chapters/[externalId]).
  const response = await request.put(`/api/series/${serie.slug}/follow`, {
    data: { alerts: true },
  });
  expect(response.status()).toBe(401);
  expect((await response.json()).error).toBeTruthy();
});

test("guardar Progreso sin sesión devuelve 401 JSON", async ({ request }) => {
  const serie = await seedSeries();
  const response = await request.put(`/api/series/${serie.slug}/progress`, {
    data: { chapterId: "cualquiera", page: 3 },
  });
  expect(response.status()).toBe(401);
  expect((await response.json()).error).toBeTruthy();
});
