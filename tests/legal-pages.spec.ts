import type { Locator, Page } from "@playwright/test";

import { expect, test } from "./support/db";
import { seedSeries } from "./support/seed";

// #94 y #104: contacto, privacidad y términos, públicas y alcanzables desde la app.

const PATHS = { Contacto: "/contacto", Privacidad: "/privacidad", Términos: "/terminos" };

/** Desde `from`, pulsa cada enlace dentro de `area` y comprueba que abre su página. */
async function followEach(page: Page, from: string, area: Locator, names: (keyof typeof PATHS)[]) {
  for (const name of names) {
    await page.goto(from);
    await area.getByRole("link", { name }).click();
    await expect(page).toHaveURL(PATHS[name]);
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  }
}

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

test("términos carga sin sesión, con título propio, canonical y en el sitemap", async ({ page, request }) => {
  const response = await page.goto("/terminos");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "Términos" })).toBeVisible();
  await expect(page).toHaveTitle("Términos · Suki");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/terminos$/);
  expect(await (await request.get("/sitemap.xml")).text()).toContain("/terminos</loc>");
});

for (const from of ["/", "/catalogo", "/entrar"]) {
  test(`desde ${from} se llega a las tres páginas`, async ({ page }) => {
    await followEach(page, from, page.getByRole("contentinfo"), ["Contacto", "Privacidad", "Términos"]);
  });
}

test("desde una Serie se llega a contacto, también con la barra fija", async ({ page }) => {
  const serie = await seedSeries();
  await page.goto(`/series/${serie.slug}`);
  await page.getByRole("contentinfo").getByRole("link", { name: "Contacto" }).click();
  await expect(page).toHaveURL("/contacto");
});

for (const from of ["/registro", "/entrar"]) {
  test(`${from} avisa de qué se acepta, con un enlace a cada página`, async ({ page }) => {
    const notice = page.getByRole("main").getByText("Al continuar aceptas los Términos y la Privacidad");
    await followEach(page, from, notice, ["Términos", "Privacidad"]);
  });
}
