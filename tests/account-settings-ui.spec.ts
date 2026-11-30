import { expect, test } from "./support/db";
import { verifiedUser } from "./support/auth";

const PASSWORD = "contrasena-larga-123";

test("Ajustes exige sesión: un visitante va a Entrar", async ({ page }) => {
  await page.goto("/ajustes");
  await expect(page).toHaveURL(/\/entrar\?next=/);
});

test("desde Ajustes se cierran todas las sesiones y la barra vuelve a Entrar", async ({ page, request }) => {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  await verifiedUser(request, input);
  // La sesión del navegador se crea entrando por el formulario.
  await page.goto("/entrar");
  await page.getByLabel("Email").fill(input.email);
  await page.getByLabel("Contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByText("@ana_lectora")).toBeVisible();

  await page.goto("/ajustes");
  await expect(page.getByRole("heading", { name: "Ajustes" })).toBeVisible();
  await page.getByRole("button", { name: "Cerrar todas las sesiones" }).click();
  // Revocar todas invalida también esta sesión: el cliente navega a Entrar
  // (sin ?next=; ese parámetro lo pone el redirect del servidor).
  await expect(page).toHaveURL(/\/entrar$/);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Entrar" })).toBeVisible();
});

test("desde Ajustes se cierran las demás sesiones y esta sigue viva", async ({ page, request }) => {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  await verifiedUser(request, input);
  await page.goto("/entrar");
  await page.getByLabel("Email").fill(input.email);
  await page.getByLabel("Contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByText("@ana_lectora")).toBeVisible();

  await page.goto("/ajustes");
  await page.getByRole("button", { name: "Cerrar las demás sesiones" }).click();
  await expect(page.getByText("Las demás sesiones quedaron cerradas")).toBeVisible();
  // La sesión del navegador sobrevive; la del contexto `request` cayó.
  await expect(page.getByText("@ana_lectora")).toBeVisible();
});

test("borrar la cuenta pide email y contraseña y confirma antes de borrar", async ({ page, request }) => {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  await verifiedUser(request, input);
  await page.goto("/entrar");
  await page.getByLabel("Email").fill(input.email);
  await page.getByLabel("Contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByText("@ana_lectora")).toBeVisible();

  await page.goto("/ajustes");
  // auth.md: la UI pide escribir el email y la contraseña.
  await page.getByLabel("Confirma tu email").fill(input.email);
  await page.getByLabel("Confirma tu contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Borrar mi cuenta" }).click();

  // El borrado es irreversible: exige confirmación explícita en un diálogo.
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Borrar definitivamente" }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: "Entrar" })).toBeVisible();
});

test("cancelar el diálogo de borrado no borra la cuenta", async ({ page, request }) => {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  await verifiedUser(request, input);
  await page.goto("/entrar");
  await page.getByLabel("Email").fill(input.email);
  await page.getByLabel("Contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByText("@ana_lectora")).toBeVisible();

  await page.goto("/ajustes");
  await page.getByLabel("Confirma tu email").fill(input.email);
  await page.getByLabel("Confirma tu contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Borrar mi cuenta" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancelar" }).click();

  await expect(page.getByRole("heading", { name: "Ajustes" })).toBeVisible();
  await expect(page.getByText("@ana_lectora")).toBeVisible();
});

test("borrar con un email que no es el de la cuenta no llega al servidor", async ({ page, request }) => {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  await verifiedUser(request, input);
  await page.goto("/entrar");
  await page.getByLabel("Email").fill(input.email);
  await page.getByLabel("Contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByText("@ana_lectora")).toBeVisible();

  await page.goto("/ajustes");
  await page.getByLabel("Confirma tu email").fill("otro@example.com");
  await page.getByLabel("Confirma tu contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Borrar mi cuenta" }).click();

  await expect(page.getByText("Escribe el email de tu cuenta para confirmar.")).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByText("@ana_lectora")).toBeVisible();
});

test("borrar con contraseña incorrecta muestra el error y no borra", async ({ page, request }) => {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  await verifiedUser(request, input);
  await page.goto("/entrar");
  await page.getByLabel("Email").fill(input.email);
  await page.getByLabel("Contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByText("@ana_lectora")).toBeVisible();

  await page.goto("/ajustes");
  await page.getByLabel("Confirma tu email").fill(input.email);
  await page.getByLabel("Confirma tu contraseña").fill("incorrecta-999");
  await page.getByRole("button", { name: "Borrar mi cuenta" }).click();
  // La contraseña solo la valida el servidor: el diálogo se abre igual.
  await page.getByRole("alertdialog").getByRole("button", { name: "Borrar definitivamente" }).click();
  await expect(page.getByText("Contraseña incorrecta.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ajustes" })).toBeVisible();
  await expect(page.getByText("@ana_lectora")).toBeVisible();
});
