import { expect, test } from "./support/db";

/**
 * Login social desde la UI con el proveedor falso (#27). El arnés corre la app
 * con `OAUTH_PROVIDER=fake`, así que el botón recorre el camino real: estado,
 * PKCE, callback y sesión en cookie.
 */
test("entrar con Google desde el formulario deja la sesión iniciada", async ({ page }) => {
  await page.goto("/entrar");
  await page.getByRole("button", { name: "Continuar con Google" }).click();

  // Sin username, la barra muestra el nombre del proveedor.
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("Lectora OAuth")).toBeVisible();
});

test("un Usuario de OAuth sin username lo elige una vez desde Ajustes", async ({ page }) => {
  await page.goto("/entrar");
  await page.getByRole("button", { name: "Continuar con Discord" }).click();
  await expect(page.getByText("Lectora OAuth")).toBeVisible();

  await page.goto("/ajustes");
  await page.getByLabel("Username").fill("ana_oauth");
  await page.getByRole("button", { name: "Guardar username" }).click();

  // La tarjeta desaparece (ya tiene username) y la barra lo muestra.
  await expect(page.getByRole("button", { name: "Guardar username" })).toHaveCount(0);
  await expect(page.getByText("@ana_oauth")).toBeVisible();
});

test("Discord sin email vuelve a Entrar con el mensaje del producto", async ({ page, request }) => {
  expect(
    (
      await request.post("/api/test/oauth", {
        data: {
          provider: "discord",
          sub: "discord-sin-email-ui",
          email: null,
          emailVerified: false,
          name: "Solo Teléfono",
        },
      })
    ).status(),
  ).toBe(200);

  await page.goto("/entrar");
  await page.getByRole("button", { name: "Continuar con Discord" }).click();

  await expect(page).toHaveURL(/\/entrar\?error=email_not_found/);
  await expect(
    page.getByText("Tu cuenta del proveedor no tiene email. Entra con otro método."),
  ).toBeVisible();
});
