import { expect, test } from "./support/db";
import { lastEmailTo, linkFrom, signUp } from "./support/auth";

const PASSWORD = "contrasena-larga-123";

test("un visitante se registra desde el formulario y ve el aviso de verificación", async ({ page }) => {
  await page.goto("/registro");
  await page.getByLabel("Email").fill("ana@example.com");
  await page.getByLabel("Nombre de usuario").fill("ana_lectora");
  await page.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Crear cuenta" }).click();

  await expect(page.getByText("Revisa tu email")).toBeVisible();
});

test("abrir el enlace de verificación deja la sesión iniciada en el navegador", async ({ page, request }) => {
  const created = await signUp(request, {
    email: "ana@example.com",
    password: PASSWORD,
    username: "ana_lectora",
    callbackURL: "/",
  });
  expect(created.status()).toBe(200);

  // El enlace del email se abre en el mismo navegador que verá la sesión.
  const url = linkFrom(await lastEmailTo(request, "ana@example.com"));
  await page.goto(url);

  // La barra densa ya no pinta «@nombre» como texto: el enlace a Ajustes
  // lleva el Usuario en su nombre accesible.
  await expect(
    page.getByRole("banner").getByRole("link", { name: "Ajustes de ana_lectora" }),
  ).toBeVisible();
});

test("entrar con un email sin verificar muestra el mensaje de verificación", async ({ page, request }) => {
  expect(
    (await signUp(request, { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" })).status(),
  ).toBe(200);

  await page.goto("/entrar");
  await page.getByLabel("Email").fill("ana@example.com");
  await page.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();

  await expect(page.getByText("Verifica tu email antes de entrar. Te reenviamos el enlace.")).toBeVisible();
});

test("entrar con credenciales correctas vuelve al Catálogo con sesión", async ({ page, request }) => {
  const created = await signUp(request, {
    email: "ana@example.com",
    password: PASSWORD,
    username: "ana_lectora",
    callbackURL: "/",
  });
  expect(created.status()).toBe(200);
  const url = linkFrom(await lastEmailTo(request, "ana@example.com"));
  expect((await request.get(url)).status()).toBe(200);

  await page.goto("/entrar?next=/");
  await page.getByLabel("Email").fill("ana@example.com");
  await page.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("banner").getByRole("link", { name: "Ajustes de ana_lectora" }),
  ).toBeVisible();
});
