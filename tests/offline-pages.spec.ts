import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { ORIGIN, verifiedUser } from "./support/auth";
import { startImageFixture } from "./support/images";
import { seedSeries } from "./support/seed";

const PASSWORD = "contrasena-larga-123";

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

test("GET /api/offline/pages/<pageId> sin sesión responde 401 JSON", async ({ request }) => {
  const images = await startImageFixture();
  try {
    const page = await pagina(images.url("/academia/capitulo-1/0.png"));
    const response = await request.get(`/api/offline/pages/${page.id}`);
    expect(response.status()).toBe(401);
    expect((await response.json()).error).toBeTruthy();
  } finally {
    await images.close();
  }
});

test("con sesión el proxy reenvía los bytes reales de la Página por su id", async ({ request }) => {
  const images = await startImageFixture();
  try {
    const page = await pagina(images.url("/academia/capitulo-1/0.png"));
    await verifiedUser(request, {
      email: "ana@example.com",
      password: PASSWORD,
      username: "ana_lectora",
    });
    const response = await request.get(`/api/offline/pages/${page.id}`, { headers: ORIGIN });
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("image/png");
    // Mismo origen y bytes reales del PNG del fixture: sin padding de cuota.
    // Next sirve el Route Handler con transfer-encoding chunked y descarta
    // Content-Length (medido): el tamaño se mide con el cuerpo, no la cabecera.
    const body = await response.body();
    expect(body.length).toBe(70); // PNG 1×1 del fixture
    expect(body.subarray(1, 4).toString()).toBe("PNG");
  } finally {
    await images.close();
  }
});

test("una Página inexistente responde 404 y una URL como parámetro no se acepta", async ({
  request,
}) => {
  await verifiedUser(request, {
    email: "ana@example.com",
    password: PASSWORD,
    username: "ana_lectora",
  });
  const missing = await request.get("/api/offline/pages/no-existe", { headers: ORIGIN });
  expect(missing.status()).toBe(404);
  // El proxy no es abierto: un id que sea una URL no resuelve ninguna Página.
  const injected = await request.get(
    `/api/offline/pages/${encodeURIComponent("https://media.example/x.png")}`,
    { headers: ORIGIN },
  );
  expect(injected.status()).toBe(404);
});

test("si la Fuente no entrega la imagen responde 502", async ({ request }) => {
  const images = await startImageFixture();
  try {
    const page = await pagina(images.url("/roto/0.png"));
    await verifiedUser(request, {
      email: "ana@example.com",
      password: PASSWORD,
      username: "ana_lectora",
    });
    const response = await request.get(`/api/offline/pages/${page.id}`, { headers: ORIGIN });
    expect(response.status()).toBe(502);
    expect((await response.json()).error).toBeTruthy();
  } finally {
    await images.close();
  }
});
