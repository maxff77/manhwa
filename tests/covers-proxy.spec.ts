import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { startImageFixture } from "./support/images";
import { seedSeries } from "./support/seed";

test("GET /api/covers/<slug> sin sesión devuelve los bytes reales con caché larga", async ({
  request,
}) => {
  const images = await startImageFixture();
  try {
    const serie = await seedSeries({ coverSourceUrl: images.url("/portadas/academia.png") });
    const response = await request.get(`/api/covers/${serie.slug}`);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("image/png");
    const cache = response.headers()["cache-control"] ?? "";
    expect(cache).toContain("public");
    expect(cache).toMatch(/max-age=\d{7,}/);
    const body = await response.body();
    expect(body.length).toBe(70);
    expect(body.subarray(1, 4).toString()).toBe("PNG");
  } finally {
    await images.close();
  }
});

test("una Serie inexistente, sin portada o una URL como slug responden 404", async ({ request }) => {
  const sinPortada = await seedSeries();
  expect((await request.get("/api/covers/no-existe")).status()).toBe(404);
  expect((await request.get(`/api/covers/${sinPortada.slug}`)).status()).toBe(404);
  const injected = await request.get(`/api/covers/${encodeURIComponent("https://media.example/x.png")}`);
  expect(injected.status()).toBe(404);
});

test("si la Fuente no entrega la portada responde 502", async ({ request }) => {
  const images = await startImageFixture();
  try {
    const serie = await seedSeries({ coverSourceUrl: images.url("/roto/portada.png") });
    const response = await request.get(`/api/covers/${serie.slug}`);
    expect(response.status()).toBe(502);
    expect((await response.json()).error).toBeTruthy();
  } finally {
    await images.close();
  }
});

test("home, Catálogo-API, Serie y formulario de acceso no contienen el host de origen y og:image es propia", async ({
  request,
}) => {
  const origin = "https://media.example";
  const serie = await seedSeries({ coverSourceUrl: `${origin}/academia.webp` });
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.chapter.create({
    // publishedAt hace única la huella de la caché de la home: sin ella, un test anterior
    // con 1 Serie y 1 Capítulo dejaba su lista (sin esta portada) hasta 60 s.
    data: { seriesId: serie.id, sourceId: source.id, externalId: "cap-1", number: 1, publishedAt: new Date() },
  });

  const home = await (await request.get("/")).text();
  expect(home).toContain(`/api/covers/${serie.slug}`);
  expect(home).not.toContain("media.example");

  const entrar = await (await request.get("/entrar")).text();
  expect(entrar).toContain(`/api/covers/${serie.slug}`);
  expect(entrar).not.toContain("media.example");

  const list = await (await request.get("/api/series")).text();
  expect(list).toContain(`/api/covers/${serie.slug}`);
  expect(list).not.toContain("media.example");
  const search = await (await request.get("/api/series?q=academia")).text();
  expect(search).toContain(`/api/covers/${serie.slug}`);
  expect(search).not.toContain("media.example");

  const pagina = await (await request.get(`/series/${serie.slug}`)).text();
  expect(pagina).not.toContain("media.example");
  expect(pagina).toMatch(new RegExp(`<img[^>]+src="/api/covers/${serie.slug}"`));
  expect(pagina).toMatch(
    new RegExp(`property="og:image" content="https?://[^"/]+/api/covers/${serie.slug}"`),
  );
});

test("una Serie sin portada se muestra con su inicial y sin imagen", async ({ page }) => {
  await seedSeries();
  await page.goto("/");
  await expect(page.locator("img[src^='/api/covers/']")).toHaveCount(0);
  await expect(page.getByTestId("serie-academia-de-la-ascension")).toContainText("A");
});
