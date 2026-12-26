import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { seedSeries } from "./support/seed";

test("la home carga sin errores y muestra el Catálogo vacío", async ({ page }) => {
  const errors: string[] = [];

  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  const response = await page.goto("/");

  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "Inicio" })).toBeVisible();
  await expect(page.getByText("El Catálogo está vacío")).toBeVisible();
  expect(errors).toEqual([]);
});

test("un visitante anónimo ve Últimos capítulos, sin buscador ni carriles por género", async ({ page }) => {
  const serie = await seedSeries({ coverSourceUrl: "https://media.example/academia.webp" });
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.chapter.create({
    data: {
      seriesId: serie.id,
      sourceId: source.id,
      externalId: "cap-201",
      number: 201,
      publishedAt: new Date("2026-11-07T13:36:00.000Z"),
    },
  });

  await page.goto("/");

  await expect(
    page.getByRole("heading", { level: 2, name: "Últimos capítulos" }),
  ).toBeVisible();

  // La tarjeta muestra título, estado y último Capítulo, y enlaza a la Serie.
  const card = page.getByRole("link", { name: /Academia de la Ascensión/ });
  await expect(card).toHaveAttribute("href", "/series/academia-de-la-ascension");
  await expect(card).toContainText("En emisión");
  await expect(card).toContainText("Capítulo 201");

  // Buscador, filtros y carriles por género se fueron a /catalogo.
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  await expect(page.getByRole("grid", { name: "Géneros" })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Últimos capítulos"]);

  // Sin sesión no hay «Continúa leyendo».
  await expect(page.getByText("Continúa leyendo")).toHaveCount(0);
});

test("el tema sigue al sistema y aplica los tokens de HeroUI", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await expect(page.locator("html")).toHaveClass(/light/);
  await expect(page.locator("body")).toHaveCSS("font-family", /Geist/);
  const lightBackground = await page.evaluate(
    () => getComputedStyle(document.body).backgroundColor,
  );

  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  const darkBackground = await page.evaluate(
    () => getComputedStyle(document.body).backgroundColor,
  );

  expect(lightBackground).not.toBe(darkBackground);
});
