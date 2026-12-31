import { expect, test } from "./support/db";
import { seedSeries } from "./support/seed";

const canonical = 'link[rel="canonical"]';

test("robots.txt y sitemap: la Serie visible está y la retirada no", async ({ request }) => {
  const serie = await seedSeries();
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("/sitemap.xml");
  expect(await (await request.get("/sitemap.xml")).text()).toContain(`/series/${serie.slug}</loc>`);

  const { prisma } = await import("../src/lib/db");
  await prisma.series.update({ where: { slug: serie.slug }, data: { deletedAt: new Date() } });
  expect(await (await request.get("/sitemap.xml")).text()).not.toContain(serie.slug);
});

test("la Serie declara título, descripción, canonical y ficha sin dejar escapar HTML", async ({ page }) => {
  const synopsis = `</script><b>x</b> ${"palabra ".repeat(40)}`;
  const serie = await seedSeries({ synopsis });
  const { prisma } = await import("../src/lib/db");
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.chapter.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "capitulo-1", number: 1 },
  });
  await page.goto(`/series/${serie.slug}`);
  await expect(page).toHaveTitle(`${serie.title}: capítulos en español · Suki`);
  await expect(page.locator(canonical)).toHaveAttribute("href", new RegExp(`/series/${serie.slug}$`));
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /^Lee .* en español en Suki\. 1 Capítulo\. .* palabra…$/);
  const ld = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? "");
  expect(ld.name).toBe(serie.title);
  expect(ld.description).toContain("</script>");
});

test("Inicio y Catálogo tienen título propio; los filtros no se indexan", async ({ page }) => {
  await seedSeries();
  await page.goto("/");
  await expect(page).toHaveTitle("Suki: leer manhwa en español");
  await page.goto("/catalogo");
  await expect(page).toHaveTitle("Catálogo de Series en español · Suki");
  await expect(page.locator(canonical)).toHaveAttribute("href", /\/catalogo$/);
  // Fuera de rango cae en la última que existe.
  await page.goto("/catalogo?page=999");
  await expect(page).toHaveTitle("Catálogo de Series en español · Suki");
  await expect(page.locator(canonical)).toHaveAttribute("href", /\/catalogo$/);
  const { prisma } = await import("../src/lib/db");
  await prisma.series.createMany({
    data: Array.from({ length: 48 }, (_, i) => ({
      slug: `serie-${i}`,
      title: `Serie ${i}`,
      titleNormalized: `serie ${i}`,
      status: "ONGOING" as const,
    })),
  });
  await page.goto("/catalogo?page=999");
  await expect(page).toHaveTitle("Catálogo, página 2 · Suki");
  await expect(page.locator(canonical)).toHaveAttribute("href", /\/catalogo\?page=2$/);
  await page.goto("/catalogo?q=academia");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.locator(canonical)).toHaveCount(0);
});

test("cuenta, zonas personales y lector van con noindex; lo público no", async ({ request }) => {
  const robots = async (path: string) => (await request.get(path, { maxRedirects: 0 })).headers()["x-robots-tag"];
  for (const path of ["/entrar", "/registro", "/biblioteca", "/descargas", "/ajustes", "/compartida/x", "/series/x/capitulo/1"]) {
    expect(await robots(path), path).toBe("noindex");
  }
  for (const path of ["/", "/catalogo", "/contacto"]) expect(await robots(path), path).toBeUndefined();
});
