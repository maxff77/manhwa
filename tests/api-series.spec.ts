import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { seedSeries } from "./support/seed";

test("GET /api/series responde una lista vacía con la base limpia", async ({ request }) => {
  const response = await request.get("/api/series");

  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ items: [], nextCursor: null });
});

test("GET /api/series lee las Series de Postgres", async ({ request }) => {
  await seedSeries();

  const response = await request.get("/api/series");

  expect(response.status()).toBe(200);

  const body = await response.json();

  expect(body.items).toHaveLength(1);
  expect(body.items[0]).toMatchObject({
    slug: "academia-de-la-ascension",
    title: "Academia de la Ascensión",
    status: "ONGOING",
    type: "MANHWA",
    latestChapter: null,
  });
  expect(body.nextCursor).toBeNull();
});

test("GET /api/series pagina con limit y cursor opaco sin repetir ni saltar Series", async ({ request }) => {
  await seedSeries();
  await seedSeries({ slug: "beta", title: "Beta", titleNormalized: "beta" });
  await seedSeries({ slug: "gamma", title: "Gamma", titleNormalized: "gamma" });

  const first = await request.get("/api/series?limit=2");
  expect(first.status()).toBe(200);
  const page1 = await first.json();
  expect(page1.items.map((s: { title: string }) => s.title)).toEqual([
    "Academia de la Ascensión",
    "Beta",
  ]);
  expect(typeof page1.nextCursor).toBe("string");

  const second = await request.get(
    `/api/series?limit=2&cursor=${encodeURIComponent(page1.nextCursor)}`,
  );
  expect(second.status()).toBe(200);
  const page2 = await second.json();
  expect(page2.items.map((s: { title: string }) => s.title)).toEqual(["Gamma"]);
  expect(page2.nextCursor).toBeNull();
});

test("GET /api/series rechaza limit fuera de rango y cursor inválido con 400", async ({ request }) => {
  for (const query of ["limit=0", "limit=51", "limit=-1", "limit=abc", "cursor=no-es-un-cursor"]) {
    const response = await request.get(`/api/series?${query}`);
    expect(response.status(), query).toBe(400);
    expect(await response.json()).toHaveProperty("error");
  }
});

test("GET /api/series combina géneros con OR y filtros distintos con AND", async ({ request }) => {
  await seedSeries();
  await seedSeries({
    slug: "romance-completo",
    title: "Romance Completo",
    titleNormalized: "romance completo",
    status: "COMPLETED",
    genres: ["Romance"],
  });
  await seedSeries({
    slug: "accion-completa",
    title: "Acción Completa",
    titleNormalized: "accion completa",
    status: "COMPLETED",
    genres: ["Acción"],
  });

  const or = await request.get("/api/series?genre=Acci%C3%B3n&genre=Romance");
  expect(or.status()).toBe(200);
  expect((await or.json()).items.map((s: { title: string }) => s.title)).toEqual([
    "Academia de la Ascensión",
    "Acción Completa",
    "Romance Completo",
  ]);

  const and = await request.get("/api/series?genre=Acci%C3%B3n&status=completed");
  expect(and.status()).toBe(200);
  expect((await and.json()).items.map((s: { title: string }) => s.title)).toEqual([
    "Acción Completa",
  ]);
});

test("GET /api/series rechaza status desconocido y devuelve lista vacía para un género sin Series", async ({ request }) => {
  await seedSeries();

  const bad = await request.get("/api/series?status=finalizado");
  expect(bad.status()).toBe(400);
  expect(await bad.json()).toHaveProperty("error");

  const unknownGenre = await request.get("/api/series?genre=Inexistente");
  expect(unknownGenre.status()).toBe(200);
  expect(await unknownGenre.json()).toEqual({ items: [], nextCursor: null });
});

test("GET /api/series ordena por último Capítulo con sort=latest y deja al final las Series sin Capítulos", async ({ request }) => {
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });

  const vieja = await seedSeries();
  const nueva = await seedSeries({ slug: "beta", title: "Beta", titleNormalized: "beta" });
  await seedSeries({ slug: "sin-capitulos", title: "Zeta Sin Capítulos", titleNormalized: "zeta sin capitulos" });

  await prisma.chapter.createMany({
    data: [
      { seriesId: vieja.id, sourceId: source.id, externalId: "cap-1", number: 1, publishedAt: new Date("2026-01-01T00:00:00.000Z") },
      { seriesId: nueva.id, sourceId: source.id, externalId: "cap-9", number: 9, publishedAt: new Date("2026-11-01T00:00:00.000Z") },
    ],
  });

  const response = await request.get("/api/series?sort=latest");
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.items.map((s: { title: string }) => s.title)).toEqual([
    "Beta",
    "Academia de la Ascensión",
    "Zeta Sin Capítulos",
  ]);
  expect(body.items[0].latestChapter).toEqual({ number: 9, publishedAt: "2026-11-01T00:00:00.000Z" });
  expect(body.items[2].latestChapter).toBeNull();
});

test("GET /api/series rechaza sort desconocido y sort junto a q con términos", async ({ request }) => {
  for (const query of ["sort=otro", "q=academia&sort=latest"]) {
    const response = await request.get(`/api/series?${query}`);
    expect(response.status(), query).toBe(400);
    expect(await response.json()).toHaveProperty("error");
  }
});

test("GET /api/series trata q sin términos como catálogo, no como búsqueda vacía", async ({ request }) => {
  await seedSeries();

  for (const query of ["q=", "q=%20%20", "q=&sort=latest"]) {
    const response = await request.get(`/api/series?${query}`);
    expect(response.status(), query).toBe(200);
    const body = await response.json();
    expect(body.items.map((s: { title: string }) => s.title), query).toEqual([
      "Academia de la Ascensión",
    ]);
  }
});

test("GET /api/series rechaza un cursor emitido con otros filtros u orden", async ({ request }) => {
  await seedSeries();
  await seedSeries({ slug: "beta", title: "Beta", titleNormalized: "beta" });
  await seedSeries({ slug: "gamma", title: "Gamma", titleNormalized: "gamma" });

  const first = await request.get("/api/series?limit=1&genre=Acci%C3%B3n");
  expect(first.status()).toBe(200);
  const cursor = (await first.json()).nextCursor;
  expect(typeof cursor).toBe("string");

  for (const query of [
    `limit=1&genre=Romance&cursor=${encodeURIComponent(cursor)}`,
    `limit=1&status=completed&cursor=${encodeURIComponent(cursor)}`,
    `limit=1&sort=latest&cursor=${encodeURIComponent(cursor)}`,
    `limit=1&cursor=${encodeURIComponent(cursor)}`,
  ]) {
    const response = await request.get(`/api/series?${query}`);
    expect(response.status(), query).toBe(400);
    expect(await response.json()).toHaveProperty("error");
  }
});

test("GET /api/series busca por título sin importar mayúsculas ni tildes", async ({ request }) => {
  await seedSeries();
  await seedSeries({ slug: "beta", title: "Beta", titleNormalized: "beta" });

  const upper = await request.get("/api/series?q=ACADEMIA");
  expect(upper.status()).toBe(200);
  const accented = await request.get("/api/series?q=acad%C3%A9mia");
  expect(accented.status()).toBe(200);

  const expected = ["Academia de la Ascensión"];
  expect((await upper.json()).items.map((s: { title: string }) => s.title)).toEqual(expected);
  expect((await accented.json()).items.map((s: { title: string }) => s.title)).toEqual(expected);
});

test("GET /api/series exige todos los términos y escapa % _ y \\ en la búsqueda", async ({ request }) => {
  await seedSeries();
  await seedSeries({ slug: "beta", title: "Beta", titleNormalized: "beta" });
  await seedSeries({
    slug: "cien-por-ciento",
    title: "100% Amor",
    titleNormalized: "100% amor",
  });

  // Términos separados, cualquier orden, sobre el mismo título.
  const both = await request.get("/api/series?q=ascension%20academia");
  expect(both.status()).toBe(200);
  expect((await both.json()).items.map((s: { title: string }) => s.title)).toEqual([
    "Academia de la Ascensión",
  ]);

  // Un término que no aparece descarta la Serie aunque el otro coincida.
  const missing = await request.get("/api/series?q=academia%20inexistente");
  expect(missing.status()).toBe(200);
  expect(await missing.json()).toEqual({ items: [], nextCursor: null });

  // El wildcard se escapa: «100%» no devuelve todo el Catálogo.
  const literal = await request.get("/api/series?q=100%25");
  expect(literal.status()).toBe(200);
  expect((await literal.json()).items.map((s: { title: string }) => s.title)).toEqual(["100% Amor"]);
});

test("GET /api/series busca también por originalTitleNormalized, término a término", async ({ request }) => {
  await seedSeries({
    slug: "rezero",
    title: "Re:Zero",
    titleNormalized: "re:zero",
    originalTitle: "Re:Zero kara Hajimeru Isekai Seikatsu",
    originalTitleNormalized: "re:zero kara hajimeru isekai seikatsu",
  });
  await seedSeries();

  // «isekai» solo está en el título original; «ascension» solo en el traducido.
  const response = await request.get("/api/series?q=isekai%20seikatsu");
  expect(response.status()).toBe(200);
  expect((await response.json()).items.map((s: { title: string }) => s.title)).toEqual(["Re:Zero"]);
});

test("GET /api/series pone coincidencias exactas y de prefijo antes que las internas", async ({ request }) => {
  await seedSeries({ slug: "zeta-sol", title: "Sol Interior", titleNormalized: "sol interior" });
  await seedSeries({ slug: "sol-y-luna", title: "Sol y Luna", titleNormalized: "sol y luna" });
  await seedSeries({ slug: "sol", title: "Sol", titleNormalized: "sol" });

  const response = await request.get("/api/series?q=sol");
  expect(response.status()).toBe(200);
  expect((await response.json()).items.map((s: { title: string }) => s.title)).toEqual([
    "Sol",
    "Sol Interior",
    "Sol y Luna",
  ]);
});

test("GET /api/series pagina la búsqueda con cursor y rechaza el de otra consulta", async ({ request }) => {
  await seedSeries();
  await seedSeries({ slug: "academia-2", title: "Academia Dos", titleNormalized: "academia dos" });
  await seedSeries({ slug: "academia-3", title: "Academia Tres", titleNormalized: "academia tres" });

  const first = await request.get("/api/series?q=academia&limit=2");
  expect(first.status()).toBe(200);
  const page1 = await first.json();
  expect(page1.items).toHaveLength(2);
  expect(typeof page1.nextCursor).toBe("string");

  const second = await request.get(
    `/api/series?q=academia&limit=2&cursor=${encodeURIComponent(page1.nextCursor)}`,
  );
  expect(second.status()).toBe(200);
  const page2 = await second.json();
  expect(page2.items).toHaveLength(1);
  expect(page2.nextCursor).toBeNull();
  const ids = [...page1.items, ...page2.items].map((s: { id: string }) => s.id);
  expect(new Set(ids).size).toBe(3);

  const foreign = await request.get(
    `/api/series?q=otra&limit=2&cursor=${encodeURIComponent(page1.nextCursor)}`,
  );
  expect(foreign.status()).toBe(400);
});

test("GET /api/series aplica filtros junto a q y valida la longitud de q", async ({ request }) => {
  await seedSeries();
  await seedSeries({
    slug: "academia-completa",
    title: "Academia Completa",
    titleNormalized: "academia completa",
    status: "COMPLETED",
    genres: ["Romance"],
  });

  const filtered = await request.get("/api/series?q=academia&status=completed&genre=Romance");
  expect(filtered.status()).toBe(200);
  expect((await filtered.json()).items.map((s: { title: string }) => s.title)).toEqual([
    "Academia Completa",
  ]);

  const tooLong = await request.get(`/api/series?q=${"a".repeat(101)}`);
  expect(tooLong.status()).toBe(400);
  expect(await tooLong.json()).toHaveProperty("error");
});

test("GET /api/series ignora los términos sobrantes a partir del octavo", async ({ request }) => {
  await seedSeries();

  const eight = "uno dos tres cuatro cinco seis siete academia";
  const response = await request.get(`/api/series?q=${encodeURIComponent(eight)}%20inexistente`);
  expect(response.status()).toBe(200);
  // El noveno término se ignora; los ocho primeros deben coincidir todos.
  expect(await response.json()).toEqual({ items: [], nextCursor: null });
});

test("una Serie marcada no aparece en el Catálogo ni en la Búsqueda, en ningún modo (#44)", async ({ request }) => {
  await seedSeries();
  await seedSeries({
    slug: "retirada",
    title: "Academia Retirada",
    titleNormalized: "academia retirada",
    deletedAt: new Date(),
  });

  for (const query of ["", "sort=latest", "q=academia", "genre=Acci%C3%B3n", "status=ongoing"]) {
    const response = await request.get(`/api/series?${query}`);
    expect(response.status(), query).toBe(200);
    const body = await response.json();
    expect(body.items.map((s: { slug: string }) => s.slug), query).toEqual([
      "academia-de-la-ascension",
    ]);
  }
});

test("GET /api/series acepta los mismos filtros repetidos en otro orden o duplicados", async ({ request }) => {
  await seedSeries();
  await seedSeries({ slug: "beta", title: "Beta", titleNormalized: "beta" });

  const first = await request.get("/api/series?limit=1&genre=Acci%C3%B3n&status=ongoing");
  expect(first.status()).toBe(200);
  const cursor = (await first.json()).nextCursor;
  expect(typeof cursor).toBe("string");

  const reordered = await request.get(
    `/api/series?status=ongoing&status=ongoing&genre=Acci%C3%B3n&limit=1&cursor=${encodeURIComponent(cursor)}`,
  );
  expect(reordered.status()).toBe(200);
});
