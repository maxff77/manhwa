import { expect, test } from "./support/db";
import { seedSeries } from "./support/seed";

// #94: contacto y privacidad, públicas y alcanzables desde la app.

test("contacto carga sin sesión y explica cómo pedir una retirada", async ({ page }) => {
  const response = await page.goto("/contacto");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "Contacto" })).toBeVisible();
  await expect(page.getByRole("link", { name: "contacto@sukis.net" }).first()).toHaveAttribute(
    "href",
    "mailto:contacto@sukis.net",
  );
  await expect(page.getByRole("heading", { name: "Retirada de contenido" })).toBeVisible();
});

test("privacidad carga sin sesión y dice qué se guarda y cómo borrar la cuenta", async ({ page }) => {
  const response = await page.goto("/privacidad");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "Privacidad" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Qué guardamos" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Cómo borrar tu cuenta" })).toBeVisible();
});

for (const from of ["/", "/catalogo", "/entrar"]) {
  test(`desde ${from} se llega a las dos páginas`, async ({ page }) => {
    for (const [name, path] of [
      ["Contacto", "/contacto"],
      ["Privacidad", "/privacidad"],
    ]) {
      await page.goto(from);
      await page.getByRole("contentinfo").getByRole("link", { name }).click();
      await expect(page).toHaveURL(path);
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    }
  });
}

test("desde una Serie se llega a contacto, también con la barra fija", async ({ page }) => {
  const serie = await seedSeries();
  await page.goto(`/series/${serie.slug}`);
  await page.getByRole("contentinfo").getByRole("link", { name: "Contacto" }).click();
  await expect(page).toHaveURL("/contacto");
});
