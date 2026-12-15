import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { startImageFixture } from "./support/images";
import { seedSeries } from "./support/seed";

/** Una Página persistida cuyo origen es el fixture local (cero red externa). */
async function pagina(url: string) {
  const serie = await seedSeries();
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.seriesSource.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" },
  });
  const chapter = await prisma.chapter.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "capitulo-1", number: 1 },
  });
  return prisma.page.create({ data: { chapterId: chapter.id, position: 0, sourceUrl: url } });
}

test("GET /api/pages/<pageId> sin sesión devuelve los bytes reales con caché larga", async ({
  request,
}) => {
  const images = await startImageFixture();
  try {
    const page = await pagina(images.url("/academia/capitulo-1/0.png"));
    const response = await request.get(`/api/pages/${page.id}`);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("image/png");
    const cache = response.headers()["cache-control"] ?? "";
    expect(cache).toContain("public");
    expect(cache).not.toContain("no-store");
    expect(cache).toMatch(/max-age=\d{7,}/);
    const body = await response.body();
    expect(body.length).toBe(70); // PNG 1×1 del fixture
    expect(body.subarray(1, 4).toString()).toBe("PNG");
  } finally {
    await images.close();
  }
});

test("una Página inexistente responde 404 y una URL como id no resuelve nada", async ({
  request,
}) => {
  expect((await request.get("/api/pages/no-existe")).status()).toBe(404);
  const injected = await request.get(
    `/api/pages/${encodeURIComponent("https://media.example/x.png")}`,
  );
  expect(injected.status()).toBe(404);
});

test("si la Fuente no entrega la imagen responde 502", async ({ request }) => {
  const images = await startImageFixture();
  try {
    const page = await pagina(images.url("/roto/0.png"));
    const response = await request.get(`/api/pages/${page.id}`);
    expect(response.status()).toBe(502);
    expect((await response.json()).error).toBeTruthy();
  } finally {
    await images.close();
  }
});
