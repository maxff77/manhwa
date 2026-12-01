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
  await expect(page.getByRole("heading", { level: 1, name: "Catálogo" })).toBeVisible();
  await expect(page.getByText("El Catálogo está vacío")).toBeVisible();
  expect(errors).toEqual([]);
});

test("un visitante anónimo ve Últimos capítulos y el filtro de géneros", async ({ page }) => {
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
  await expect(page.getByRole("grid", { name: "Géneros" })).toBeVisible();
  await expect(page.getByText("1 Serie", { exact: true })).toBeVisible();

  // La tarjeta muestra título, estado y último Capítulo, y enlaza a la Serie.
  const card = page.getByRole("link", { name: /Academia de la Ascensión/ });
  await expect(card).toHaveAttribute("href", "/series/academia-de-la-ascension");
  await expect(card).toContainText("En emisión");
  await expect(card).toContainText("Capítulo 201");

  // Cada género es un chip seleccionable del filtro.
  await expect(page.getByRole("row", { name: "Acción", exact: true })).toBeVisible();

  // Sin sesión no hay «Continúa leyendo».
  await expect(page.getByText("Continúa leyendo")).toHaveCount(0);
});

test("marcar géneros filtra el Catálogo y la URL guarda la selección", async ({ page }) => {
  await seedSeries();
  await seedSeries({
    slug: "romance-completo",
    title: "Romance Completo",
    titleNormalized: "romance completo",
    status: "COMPLETED",
    genres: ["Romance"],
  });

  await page.goto("/");
  await page.getByRole("row", { name: "Romance", exact: true }).click();

  await expect(page).toHaveURL("/?genre=Romance");
  await expect(page.getByRole("heading", { level: 2, name: "Romance" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("1 Serie de Romance");
  await expect(page.getByRole("link", { name: /Romance Completo/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Academia de la Ascensión/ })).toHaveCount(0);

  // Varios géneros a la vez: Series de cualquiera de ellos.
  await page.getByRole("row", { name: "Acción", exact: true }).click();
  await expect(page).toHaveURL("/?genre=Acci%C3%B3n&genre=Romance");
  await expect(page.getByRole("heading", { level: 2, name: "Acción o Romance" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("2 Series de Acción o Romance");
  await expect(page.getByRole("link", { name: /Academia de la Ascensión/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Romance Completo/ })).toBeVisible();

  await page.getByRole("link", { name: "Quitar filtros" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { level: 2, name: "Últimos capítulos" })).toBeVisible();

  // Sin resultados, el aviso cuelga del h2 de la sección.
  await page.goto("/?genre=Inexistente");
  await expect(
    page.getByRole("heading", { level: 3, name: "Ninguna Serie con esos filtros" }),
  ).toBeVisible();
});

test("el buscador encuentra una Serie por título y la URL guarda q", async ({ page }) => {
  await seedSeries();
  await seedSeries({ slug: "beta", title: "Beta", titleNormalized: "beta" });

  await page.goto("/");
  const search = page.getByRole("searchbox", { name: "Buscar Series" });
  await search.fill("ACADEMIA");
  await search.press("Enter");

  await expect(page).toHaveURL("/?q=ACADEMIA");
  await expect(page.getByRole("link", { name: /Academia de la Ascensión/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Beta/ })).toHaveCount(0);
});

test("la rejilla de búsqueda ordena por relevancia: exacto, prefijo y luego el resto", async ({ page }) => {
  await seedSeries({ slug: "sol-interior", title: "Sol Interior", titleNormalized: "sol interior" });
  await seedSeries({ slug: "sol-y-luna", title: "Sol y Luna", titleNormalized: "sol y luna" });
  await seedSeries({ slug: "sol", title: "Sol", titleNormalized: "sol" });

  await page.goto("/?q=sol");

  const titles = page.locator('section[aria-labelledby="results-title"] ul > li a');
  await expect(titles).toHaveCount(3);
  await expect(titles.nth(0)).toContainText("Sol");
  await expect(titles.nth(1)).toContainText("Sol Interior");
  await expect(titles.nth(2)).toContainText("Sol y Luna");
});

test("el filtro de estado combina con la búsqueda y cambiar un criterio descarta el cursor", async ({ page }) => {
  await seedSeries();
  await seedSeries({
    slug: "academia-completa",
    title: "Academia Completa",
    titleNormalized: "academia completa",
    status: "COMPLETED",
  });

  await page.goto("/?q=academia");
  await page.getByRole("button", { name: "Estado" }).click();
  await page.getByRole("option", { name: "Completada" }).click();
  await page.keyboard.press("Escape");

  await expect(page).toHaveURL(/status=completed/);
  await expect(page).toHaveURL(/q=academia/);
  await expect(page.getByRole("link", { name: /Academia Completa/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Academia de la Ascensión/ })).toHaveCount(0);

  // Cambiar cualquier criterio descarta el cursor: la URL nunca lo arrastra.
  await expect(page).not.toHaveURL(/cursor=/);
});

test("una Serie marcada desaparece del Catálogo y de la Búsqueda en la home (#44)", async ({ page }) => {
  await seedSeries();
  await seedSeries({
    slug: "retirada",
    title: "Academia Retirada",
    titleNormalized: "academia retirada",
    deletedAt: new Date(),
  });

  // Vista sin criterios: solo la visible, y el recuento no cuenta la retirada.
  await page.goto("/");
  await expect(page.getByTestId("serie-academia-de-la-ascension")).toBeVisible();
  await expect(page.getByTestId("serie-retirada")).toHaveCount(0);
  await expect(page.getByText("1 Serie", { exact: true })).toBeVisible();

  // Búsqueda por título: la retirada tampoco aparece ni suma al total.
  await page.goto("/?q=academia");
  await expect(page.getByRole("status")).toContainText("1 Serie");
  await expect(page.getByTestId("serie-academia-de-la-ascension")).toBeVisible();
  await expect(page.getByTestId("serie-retirada")).toHaveCount(0);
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
