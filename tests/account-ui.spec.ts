import { expect, test } from "./support/db";
import { lastEmailTo, linkFrom, signOut, verifiedUser } from "./support/auth";

const PASSWORD = "contrasena-larga-123";
const NUEVA = "contrasena-nueva-456";

test("desde Entrar se pide el reset y la página responde igual exista o no la cuenta", async ({ page }) => {
  await page.goto("/entrar");
  await page.getByRole("link", { name: "¿Olvidaste tu contraseña?" }).click();
  await expect(page).toHaveURL(/\/recuperar$/);
  await page.getByLabel("Email").fill("nadie@example.com");
  await page.getByRole("button", { name: "Enviar enlace" }).click();
  await expect(page.getByText("Revisa tu email")).toBeVisible();
});

test("el enlace del email lleva a elegir contraseña nueva y entrar con ella", async ({ page, request }) => {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  await verifiedUser(request, input);
  expect((await signOut(request)).status()).toBe(200);

  await page.goto("/recuperar");
  await page.getByLabel("Email").fill(input.email);
  await page.getByRole("button", { name: "Enviar enlace" }).click();
  await expect(page.getByText("Revisa tu email")).toBeVisible();

  // El enlace real del emisor falso; nada de tokens fabricados.
  const url = linkFrom(await lastEmailTo(request, input.email));
  await page.goto(url);
  await expect(page).toHaveURL(/\/restablecer\?token=/);
  await page.getByLabel("Contraseña nueva").fill(NUEVA);
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
  await expect(page.getByText("Contraseña actualizada")).toBeVisible();

  // Se ancla el enlace del aviso de éxito, dentro del contenido.
  await page.locator("#contenido").getByRole("link", { name: "Entrar" }).click();
  await page.getByLabel("Email").fill(input.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(NUEVA);
  await page.getByRole("button", { name: "Entrar" }).click();
  // La barra densa ya no pinta «@nombre» como texto: el enlace a Ajustes
  // lleva el Usuario en su nombre accesible.
  await expect(
    page.getByRole("banner").getByRole("link", { name: "Ajustes de ana_lectora" }),
  ).toBeVisible();
});

test("un enlace de reset caducado muestra el error y ofrece pedir otro", async ({ page }) => {
  await page.goto("/restablecer?error=INVALID_TOKEN");
  await expect(page.getByText("El enlace no es válido o ya caducó")).toBeVisible();
  await expect(page.getByRole("link", { name: "Pedir otro enlace" })).toBeVisible();
});
