import { expect, test } from "./support/db";
import { seedSeries } from "./support/seed";

test("marcar géneros filtra el Catálogo y la URL guarda la selección", async ({ page }) => {
  await seedSeries();
  await seedSeries({
    slug: "romance-completo",
    title: "Romance Completo",
    titleNormalized: "romance completo",
    status: "COMPLETED",
    genres: ["Romance"],
  });

  await page.goto("/catalogo");
  await page.getByRole("row", { name: "Romance", exact: true }).click();

  await expect(page).toHaveURL("/catalogo?genre=Romance");
  await expect(page.getByRole("heading", { level: 2, name: "Romance" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("1 Serie de Romance");
  await expect(page.getByRole("link", { name: /Romance Completo/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Academia de la Ascensión/ })).toHaveCount(0);

  // Varios géneros a la vez: Series de cualquiera de ellos.
  await page.getByRole("row", { name: "Acción", exact: true }).click();
  await expect(page).toHaveURL("/catalogo?genre=Acci%C3%B3n&genre=Romance");
  await expect(page.getByRole("heading", { level: 2, name: "Acción o Romance" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("2 Series de Acción o Romance");
  await expect(page.getByRole("link", { name: /Academia de la Ascensión/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Romance Completo/ })).toBeVisible();

  await page.getByRole("link", { name: "Quitar filtros" }).click();
  await expect(page).toHaveURL("/catalogo");
  await expect(page.getByRole("heading", { level: 2, name: "Todas las Series" })).toBeAttached();

  // Sin resultados, el aviso cuelga del h2 de la sección.
  await page.goto("/catalogo?genre=Inexistente");
  await expect(
    page.getByRole("heading", { level: 3, name: "Ninguna Serie con esos filtros" }),
  ).toBeVisible();
});

test("el buscador encuentra una Serie por título y la URL guarda q", async ({ page }) => {
  await seedSeries();
  await seedSeries({ slug: "beta", title: "Beta", titleNormalized: "beta" });

  await page.goto("/catalogo");
  const search = page.getByRole("searchbox", { name: "Buscar Series" });
  await search.fill("ACADEMIA");
  await search.press("Enter");

  await expect(page).toHaveURL("/catalogo?q=ACADEMIA");
  await expect(page.getByRole("link", { name: /Academia de la Ascensión/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Beta/ })).toHaveCount(0);
});

test("la rejilla de búsqueda ordena por relevancia: exacto, prefijo y luego el resto", async ({ page }) => {
  await seedSeries({ slug: "sol-interior", title: "Sol Interior", titleNormalized: "sol interior" });
  await seedSeries({ slug: "sol-y-luna", title: "Sol y Luna", titleNormalized: "sol y luna" });
  await seedSeries({ slug: "sol", title: "Sol", titleNormalized: "sol" });

  await page.goto("/catalogo?q=sol");

  const titles = page.locator('section[aria-labelledby="results-title"] ul > li a');
  await expect(titles).toHaveCount(3);
  await expect(titles.nth(0)).toContainText("Sol");
  await expect(titles.nth(1)).toContainText("Sol Interior");
  await expect(titles.nth(2)).toContainText("Sol y Luna");
});

test("el filtro de estado combina con la búsqueda y cambiar un criterio descarta la página", async ({ page }) => {
  await seedSeries();
  await seedSeries({
    slug: "academia-completa",
    title: "Academia Completa",
    titleNormalized: "academia completa",
    status: "COMPLETED",
  });

  await page.goto("/catalogo?q=academia&page=2&cursor=abc");
  await page.getByRole("button", { name: "Estado" }).click();
  await page.getByRole("option", { name: "Completada" }).click();
  await page.keyboard.press("Escape");

  await expect(page).toHaveURL("/catalogo?q=academia&status=completed");
  await expect(page.getByRole("link", { name: /Academia Completa/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Academia de la Ascensión/ })).toHaveCount(0);
});

test("una Serie marcada desaparece del inicio, del Catálogo y de la Búsqueda (#44)", async ({ page }) => {
  await seedSeries();
  await seedSeries({
    slug: "retirada",
    title: "Academia Retirada",
    titleNormalized: "academia retirada",
    deletedAt: new Date(),
  });

  await page.goto("/");
  await expect(page.getByTestId("serie-academia-de-la-ascension")).toBeVisible();
  await expect(page.getByTestId("serie-retirada")).toHaveCount(0);

  // Vista sin criterios: solo la visible, y el recuento no cuenta la retirada.
  await page.goto("/catalogo");
  await expect(page.getByTestId("serie-academia-de-la-ascension")).toBeVisible();
  await expect(page.getByTestId("serie-retirada")).toHaveCount(0);
  await expect(page.getByText("1 Serie", { exact: true })).toBeVisible();

  // Búsqueda por título: la retirada tampoco aparece ni suma al total.
  await page.goto("/catalogo?q=academia");
  await expect(page.getByRole("status")).toContainText("1 Serie");
  await expect(page.getByTestId("serie-academia-de-la-ascension")).toBeVisible();
  await expect(page.getByTestId("serie-retirada")).toHaveCount(0);
});

test("se llega a cualquier Serie pasando de página con el teclado; la URL guarda filtros y página", async ({ page }) => {
  // 50 Series sin Capítulos: ordenan por título, 48 en la primera página.
  for (let n = 1; n <= 50; n++) {
    const id = String(n).padStart(2, "0");
    await seedSeries({ slug: `serie-${id}`, title: `Serie ${id}`, titleNormalized: `serie ${id}` });
  }
  const cards = page.locator('section[aria-labelledby="results-title"] ul > li a');

  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/catalogo?genre=Acci%C3%B3n");
  await expect(cards).toHaveCount(48);
  const nav = page.getByRole("navigation", { name: "Paginación" });
  await expect(nav).toContainText("Página 1 de 2");
  await nav.getByRole("link", { name: "Siguiente" }).focus();
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL("/catalogo?genre=Acci%C3%B3n&page=2");
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(1)).toContainText("Serie 50");
  await expect(nav.getByRole("link", { name: "Siguiente" })).toHaveCount(0);

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);

  await nav.getByRole("link", { name: "Anterior" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/catalogo?genre=Acci%C3%B3n");
  await expect(cards).toHaveCount(48);

  // Una página fuera de rango muestra la última, no un resultado vacío.
  await page.goto("/catalogo?page=99");
  await expect(cards).toHaveCount(2);
});

test("los enlaces antiguos de la home redirigen a /catalogo conservando los criterios", async ({ page }) => {
  for (const query of ["q=sol", "genre=Acci%C3%B3n&genre=Romance", "status=completed"]) {
    await page.goto(`/?${query}`);
    await expect(page).toHaveURL(`/catalogo?${query}`);
  }
});

test("la barra marca Inicio o Catálogo y «‹ Catálogo» sube a /catalogo", async ({ page }) => {
  await seedSeries();
  const nav = page.getByRole("navigation", { name: "Navegación principal" });
  const inicio = nav.getByRole("link", { name: "Inicio" });
  const catalogo = nav.getByRole("link", { name: "Catálogo" });

  await page.goto("/");
  await expect(inicio).toHaveAttribute("aria-current", "page");
  await expect(catalogo).not.toHaveAttribute("aria-current");

  await catalogo.click();
  await expect(page).toHaveURL("/catalogo");
  await expect(catalogo).toHaveAttribute("aria-current", "page");
  await expect(inicio).not.toHaveAttribute("aria-current");

  await page.goto("/series/academia-de-la-ascension");
  await expect(page.locator("header .nh-back")).toHaveAttribute("href", "/catalogo");
});

test("con el Catálogo vacío las dos páginas avisan, sin secciones vacías", async ({ page }) => {
  for (const path of ["/", "/catalogo"]) {
    await page.goto(path);
    await expect(page.getByText("El Catálogo está vacío")).toBeVisible();
    await expect(page.locator("#contenido section")).toHaveCount(0);
    await expect(page.getByRole("searchbox")).toHaveCount(0);
  }
});

test("en móvil ninguna de las dos páginas se desplaza en horizontal", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await seedSeries();

  for (const path of ["/", "/catalogo"]) {
    await page.goto(path);
    await expect(page.getByTestId("serie-academia-de-la-ascension")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
    // Los rótulos se ocultan en móvil; el nombre accesible se mantiene.
    await expect(page.getByRole("link", { name: "Inicio" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Catálogo" })).toBeVisible();
  }
});
