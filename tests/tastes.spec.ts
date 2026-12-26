import type { Page } from "@playwright/test";

import { lastEmailTo, linkFrom, signUp } from "./support/auth";
import { expect, test } from "./support/db";
import { seedSeries } from "./support/seed";

// Gustos al registrarse (#91).

test("un Usuario nuevo ve el paso de gustos una sola vez; saltarlo cuenta como respondido", async ({
  page,
  request,
}) => {
  const email = "ana@example.com";
  const created = await signUp(request, {
    email,
    password: "contrasena-larga-123",
    username: "ana_lectora",
    callbackURL: "/",
  });
  expect(created.status()).toBe(200);
  await page.goto(linkFrom(await lastEmailTo(request, email)));

  await expect(page).toHaveURL(/\/gustos$/);
  await page.getByRole("button", { name: "Saltar" }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.goto("/gustos");
  await expect(page).toHaveURL(/\/$/);
});

const featuredOf = (page: Page) => page.getByRole("region", { name: "Destacada de hoy" });

function serie(slug: string, title: string, genres: string[]) {
  return seedSeries({ slug, title, titleNormalized: title.toLowerCase(), genres });
}

test("tras entrar por primera vez con Google, la Serie conocida elegida se refleja en el inicio", async ({ page }) => {
  await serie("subo-de-nivel-solo", "Subo de nivel solo", ["Acción", "Aventura"]);
  await serie("parecida", "Parecida", ["Acción", "Aventura"]);
  await serie("otra", "Otra", ["Romance"]);

  await page.goto("/entrar");
  await page.getByRole("button", { name: "Continuar con Google" }).click();
  await expect(page).toHaveURL(/\/gustos$/);

  // Con teclado: la casilla lleva el título como nombre accesible.
  const choice = page.getByRole("checkbox", { name: "Subo de nivel solo" });
  await choice.focus();
  await page.keyboard.press("Space");
  await expect(choice).toBeChecked();
  await page.getByRole("button", { name: "Guardar" }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(featuredOf(page).getByRole("heading", { level: 3 })).toHaveText("Parecida");
  await expect(featuredOf(page)).toContainText("Porque elegiste Subo de nivel solo");
});

test("elegir solo un género también se refleja en el inicio, en móvil y sin desborde", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await serie("amor", "Amor", ["Romance"]);
  await serie("golpes", "Golpes", ["Acción"]);

  await page.goto("/entrar");
  await page.getByRole("button", { name: "Continuar con Discord" }).click();
  await page.getByRole("checkbox", { name: "Romance" }).check();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole("button", { name: "Guardar" }).click();

  await expect(featuredOf(page).getByRole("heading", { level: 3 })).toHaveText("Amor");
  await expect(featuredOf(page)).toContainText("Más de Romance");
});

test("registrarse desde otra página pasa por el paso y después vuelve a ella", async ({ page, request }) => {
  const email = "ana@example.com";
  await page.goto("/registro?next=/catalogo");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Nombre de usuario").fill("ana_lectora");
  await page.getByLabel("Contraseña", { exact: true }).fill("contrasena-larga-123");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(page.getByText("Revisa tu email")).toBeVisible();
  await page.goto(linkFrom(await lastEmailTo(request, email)));

  await expect(page).toHaveURL(/\/gustos\?next=/);
  await page.getByRole("button", { name: "Saltar" }).click();
  await expect(page).toHaveURL(/\/catalogo$/);
});

test("un Usuario nuevo de Google que venía a otra página también pasa por el paso", async ({ page }) => {
  await page.goto("/entrar?next=/catalogo");
  await page.getByRole("button", { name: "Continuar con Google" }).click();

  await expect(page).toHaveURL(/\/gustos\?next=/);
  await page.getByRole("button", { name: "Saltar" }).click();
  await expect(page).toHaveURL(/\/catalogo$/);
});

test("el paso de gustos no redirige fuera del sitio", async ({ page }) => {
  await page.goto("/entrar");
  await page.getByRole("button", { name: "Continuar con Google" }).click();
  await expect(page).toHaveURL(/\/gustos$/);

  await page.goto(`/gustos?next=${encodeURIComponent("/..//example.com")}`);
  await page.getByRole("button", { name: "Saltar" }).click();
  await expect(page).toHaveURL("http://127.0.0.1:3100/");
});
