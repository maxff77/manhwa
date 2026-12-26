import type { Page } from "@playwright/test";

import { prisma } from "../src/lib/db";
import { loadFeatured } from "../src/lib/featured";
import { verifiedUser } from "./support/auth";
import { expect, test } from "./support/db";
import { seedSeries } from "./support/seed";

// Recomendaciones personales (#90). Las candidatas no son conocidas ni las sigue
// nadie salvo que el test lo diga: solo pueden entrar por género.

const ROMANCE = ["Romance", "Drama"];
const ACTION = ["Acción", "Aventura"];

function serie(slug: string, genres: string[], extra: Parameters<typeof seedSeries>[0] = {}) {
  return seedSeries({ slug, title: slug, titleNormalized: slug, genres, ...extra });
}

/** Registra e inicia sesión en la página. */
async function signedIn(page: Page, username: string) {
  const email = `${username}@example.com`;
  await verifiedUser(page.request, { email, password: "contrasena-larga-123", username });
  return (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
}

/** Capítulo 1 de la Serie, con la Fuente falsa creada una vez. */
async function chapterOf(seriesId: string) {
  const source = await prisma.source.upsert({
    where: { slug: "fake" },
    update: {},
    create: { slug: "fake", name: "Fuente falsa" },
  });
  return prisma.chapter.create({ data: { seriesId, sourceId: source.id, externalId: "cap-1", number: 1 } });
}

async function started(userId: string, seriesId: string) {
  const chapter = await chapterOf(seriesId);
  await prisma.progress.create({ data: { userId, seriesId, chapterId: chapter.id, page: 0 } });
}

const featuredOf = (page: Page) => page.getByRole("region", { name: "Destacada de hoy" });
const recommendedOf = (page: Page) => page.getByRole("region", { name: "Recomendadas" });

/** Slugs que el inicio propone: la destacada y las recomendadas. */
async function proposed(page: Page) {
  await expect(featuredOf(page)).toBeVisible();
  const hrefs = await page
    .locator('section[aria-labelledby="destacada"] a, section:has(h2:text-is("Recomendadas")) li a')
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")!.split("/")[2]));
  return [...new Set(hrefs)].sort();
}

test("dos Usuarios con lecturas distintas ven propuestas distintas, con la Serie que las causó", async ({
  page,
  browser,
}) => {
  const amor = await serie("amor", ROMANCE);
  const golpes = await serie("golpes", ACTION);
  await serie("romance-a", ROMANCE);
  await serie("romance-b", ROMANCE);
  await serie("accion-a", ACTION);
  await serie("accion-b", ACTION);

  await started(await signedIn(page, "ana"), amor.id);
  await page.goto("/");
  await expect(featuredOf(page).getByRole("heading", { level: 3 })).toHaveText(/^romance-/);
  await expect(featuredOf(page)).toContainText("Porque leíste amor");
  await expect(recommendedOf(page).getByRole("listitem").first()).toContainText(/romance-.*Porque leíste amor/s);

  const other = await (await browser.newContext()).newPage();
  await started(await signedIn(other, "beto"), golpes.id);
  await other.goto("/");
  await expect(featuredOf(other).getByRole("heading", { level: 3 })).toHaveText(/^accion-/);
  await expect(featuredOf(other)).toContainText("Porque leíste golpes");
  await other.context().close();
});

test("no se propone nada empezado, Leído en parte, seguido, erótico ni retirado", async ({ page }) => {
  const userId = await signedIn(page, "ana");
  await started(userId, (await serie("empezada", ROMANCE)).id);
  const chapter = await chapterOf((await serie("leida", ROMANCE)).id);
  await prisma.chapterRead.create({ data: { userId, chapterId: chapter.id } });
  const followed = await serie("seguida", ROMANCE);
  await prisma.follow.create({ data: { userId, seriesId: followed.id } });
  await serie("erotica", ROMANCE, { erotic: true });
  await serie("retirada", ROMANCE, { deletedAt: new Date() });
  await serie("libre", ROMANCE);

  await page.goto("/");

  expect(await proposed(page)).toEqual(["libre"]);
});

test("una Colección también es señal y el motivo la nombra", async ({ page }) => {
  const userId = await signedIn(page, "ana");
  const saved = await serie("guardada", ROMANCE);
  await prisma.collection.create({
    data: { userId, name: "luego", series: { create: { seriesId: saved.id, position: 0 } } },
  });
  await serie("libre", ROMANCE);

  await page.goto("/");

  await expect(page.getByText("Porque guardaste guardada")).toBeVisible();
});

test("con un solo género en común el motivo nombra el género", async ({ page }) => {
  const userId = await signedIn(page, "ana");
  await started(userId, (await serie("golpes", ACTION)).id);
  await serie("subo-de-nivel-solo", ["Acción"]);

  await page.goto("/");

  await expect(featuredOf(page)).toContainText("Popular en Acción");
});

test("la destacada se mantiene en el día aunque otro Usuario siga otra candidata", async ({ page }) => {
  const userId = await signedIn(page, "ana");
  await started(userId, (await serie("amor", ROMANCE)).id);
  const others = [];
  for (const slug of ["r1", "r2", "r3", "r4", "r5"]) others.push(await serie(slug, ROMANCE));
  await page.goto("/");
  const title = await featuredOf(page).getByRole("heading", { level: 3 }).innerText();

  await prisma.user.create({ data: { id: "beto", name: "beto", email: "beto@example.com" } });
  await prisma.follow.createMany({ data: others.map((s) => ({ userId: "beto", seriesId: s.id })) });
  await page.reload();

  await expect(featuredOf(page).getByRole("heading", { level: 3 })).toHaveText(title);
});

test("con sesión y sin señales se ve lo general", async ({ page }) => {
  await signedIn(page, "ana");
  await serie("subo-de-nivel-solo", ACTION);

  await page.goto("/");

  await expect(featuredOf(page)).toContainText("Una Serie muy conocida");
});

test("con una sola conocida entre las coincidencias, la destacada sigue cambiando de día", async () => {
  await prisma.user.create({ data: { id: "ana", name: "ana", email: "ana@example.com" } });
  await started("ana", (await serie("golpes", ACTION)).id);
  for (const slug of ["subo-de-nivel-solo", "accion-a", "accion-b"]) await serie(slug, ACTION);

  const featured = new Set<string>();
  for (let day = 1; day <= 14; day++) {
    featured.add((await loadFeatured(Date.UTC(2026, 0, day), "ana"))!.featured.slug);
  }

  expect(featured.size).toBeGreaterThan(1);
});

test("no dice «Popular» de una Serie que nadie sigue ni lee", async ({ page }) => {
  const userId = await signedIn(page, "ana");
  await started(userId, (await serie("golpes", ACTION)).id);
  await serie("nueva", ["Acción"]);

  await page.goto("/");

  await expect(featuredOf(page)).toContainText("Más de Acción");
});
