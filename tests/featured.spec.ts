import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { seedSeries } from "./support/seed";

// Serie destacada y recomendadas (#89). Se siembra una sola candidata cuando se
// afirma cuál es la destacada: la elección depende de la fecha.

test("la destacada dice por qué aparece y «Empezar a leer» abre el primer Capítulo", async ({ page }) => {
  const serie = await seedSeries({
    slug: "subo-de-nivel-solo",
    title: "Subo de nivel solo",
    titleNormalized: "subo de nivel solo",
    synopsis: "El cazador más débil empieza a subir de nivel.",
  });
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.chapter.createMany({
    data: [2, 1].map((number) => ({
      seriesId: serie.id,
      sourceId: source.id,
      externalId: `cap-${number}`,
      number,
    })),
  });

  await page.goto("/");

  const featured = page.getByRole("region", { name: "Destacada de hoy" });
  await expect(featured.getByRole("heading", { level: 3, name: "Subo de nivel solo" })).toBeVisible();
  await expect(featured).toContainText("Una Serie muy conocida");
  await expect(featured).toContainText("El cazador más débil empieza a subir de nivel.");
  await expect(featured.getByRole("list", { name: "Géneros" })).toContainText("Acción");

  await featured.getByRole("link", { name: "Empezar a leer" }).click();
  await expect(page).toHaveURL("/series/subo-de-nivel-solo/capitulo/cap-1");
});

const known = { slug: "subo-de-nivel-solo", title: "Subo de nivel solo", titleNormalized: "subo de nivel solo" };

test("sin candidatas no hay destacada: eróticas, retiradas y no seguidas quedan fuera", async ({ page }) => {
  await seedSeries({ ...known, erotic: true });
  await seedSeries({ slug: "torre-sin-fin", title: "Torre sin Fin", titleNormalized: "torre sin fin", deletedAt: new Date() });
  await seedSeries();

  await page.goto("/");

  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Últimos capítulos"]);
});

test("las recomendadas van por seguidores y el empate por actualización y Capítulo más alto", async ({ page }) => {
  await seedSeries(known);
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  const users = await Promise.all(
    ["ana", "beto"].map((id) => prisma.user.create({ data: { id, name: id, email: `${id}@example.com` } })),
  );
  // "Antigua" guarda más Capítulos que las demás: no debe contar.
  const rows = [
    { slug: "antigua", numbers: [1, 2, 3], day: "01", followers: 1 },
    { slug: "reciente-corta", numbers: [10], day: "05", followers: 1 },
    { slug: "reciente-larga", numbers: [90], day: "05", followers: 1 },
    { slug: "popular", numbers: [1], day: "01", followers: 2 },
    { slug: "erotica", numbers: [1], day: "09", followers: 2, erotic: true },
  ];
  for (const { slug, numbers, day, followers, erotic } of rows) {
    const serie = await seedSeries({ slug, title: slug, titleNormalized: slug, erotic });
    await prisma.chapter.createMany({
      data: numbers.map((number) => ({
        seriesId: serie.id,
        sourceId: source.id,
        externalId: `cap-${number}`,
        number,
        publishedAt: new Date(`2026-11-${day}T${number === 2 ? 13 : 12}:00:00.000Z`),
      })),
    });
    await prisma.follow.createMany({
      data: users.slice(0, followers).map((user) => ({ userId: user.id, seriesId: serie.id })),
    });
  }

  await page.goto("/");

  const links = page.getByRole("region", { name: "Recomendadas" }).getByRole("listitem").getByRole("link");
  await expect(links).toHaveCount(4);
  // La tarjeta dice el número y la fecha del mismo Capítulo, como en «Últimos capítulos».
  await expect(links.nth(3)).toContainText("Capítulo 2");
  expect(await links.evaluateAll((all) => all.map((link) => link.getAttribute("href")))).toEqual(
    ["popular", "reciente-larga", "reciente-corta", "antigua"].map((slug) => `/series/${slug}`),
  );
});

test("en el móvil la destacada no desborda y se recorre con el teclado", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await seedSeries({
    ...known,
    title: "Un título larguísimo que no cabe en una sola línea de un teléfono estrecho",
    synopsis: "Sinopsis muy larga. ".repeat(60),
    genres: ["Acción", "Aventura", "Fantasía", "Pantallas de sistemas", "Reencarnación"],
    coverSourceUrl: "https://media.example/solo.webp",
  });

  await page.goto("/");

  const link = page.getByRole("region", { name: "Destacada de hoy" }).getByRole("link", { name: /^Ver la Serie:/ });
  await link.focus();
  await expect(link).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/series/subo-de-nivel-solo");
});

test("si la Fuente falla, el inicio se ve igual y sin «Empezar a leer»", async ({ page }) => {
  const serie = await seedSeries(known);
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.seriesSource.create({ data: { seriesId: serie.id, sourceId: source.id, externalId: "no-existe" } });

  const response = await page.goto("/");

  expect(response?.status()).toBe(200);
  const featured = page.getByRole("region", { name: "Destacada de hoy" });
  await expect(featured.getByRole("link", { name: /^Ver la Serie:/ })).toBeVisible();
  await expect(featured.getByRole("link", { name: "Empezar a leer" })).toHaveCount(0);
});
