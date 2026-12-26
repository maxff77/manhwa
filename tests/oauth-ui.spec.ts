import { expect, test } from "./support/db";
import { lastEmailTo, linkFrom, signUp } from "./support/auth";

/**
 * Login social desde la UI con el proveedor falso (#27). El arnés corre la app
 * con `OAUTH_PROVIDER=fake`, así que el botón recorre el camino real: estado,
 * PKCE, callback y sesión en cookie.
 */
test("entrar con Google desde el formulario deja la sesión iniciada", async ({ page }) => {
  await page.goto("/entrar");
  await page.getByRole("button", { name: "Continuar con Google" }).click();

  // Sin username, la barra nombra el enlace a Ajustes con el nombre del
  // proveedor: ya no lo pinta como texto visible (solo la inicial).
  // Cuenta nueva: pasa por el paso de gustos (#91) antes del inicio.
  await page.getByRole("button", { name: "Saltar" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("banner").getByRole("link", { name: "Ajustes de Lectora OAuth" }),
  ).toBeVisible();
});

test("un Usuario de OAuth sin username lo elige una vez desde Ajustes", async ({ page }) => {
  await page.goto("/entrar");
  await page.getByRole("button", { name: "Continuar con Discord" }).click();
  await expect(
    page.getByRole("banner").getByRole("link", { name: "Ajustes de Lectora OAuth" }),
  ).toBeVisible();

  await page.goto("/ajustes");
  await page.getByLabel("Nombre de usuario").fill("ana_oauth");
  await page.getByRole("button", { name: "Guardar nombre de usuario" }).click();

  // El formulario desaparece (ya tiene nombre de usuario) y la barra nombra el
  // enlace a Ajustes con él: la barra densa solo pinta la inicial como texto.
  await expect(page.getByRole("button", { name: "Guardar nombre de usuario" })).toHaveCount(0);
  await expect(
    page.getByRole("banner").getByRole("link", { name: "Ajustes de ana_oauth" }),
  ).toBeVisible();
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

test("un email local sin verificar ofrece reenviar el enlace y lo envía", async ({ page, request }) => {
  // Cuenta local sin verificar: la vinculación implícita no ocurre (auth.md).
  expect(
    (
      await signUp(request, {
        email: "ana@example.com",
        password: "contrasena-larga-123",
        username: "ana_lectora",
      })
    ).status(),
  ).toBe(200);

  await request.post("/api/test/oauth", {
    data: {
      provider: "google",
      sub: "google-ana-sin-verificar-ui",
      email: "ana@example.com",
      emailVerified: true,
      name: "Ana Google",
    },
  });

  await page.goto("/entrar");
  await page.getByRole("button", { name: "Continuar con Google" }).click();
  await expect(page).toHaveURL(/\/entrar\?error=account_not_linked/);

  // El error deja salida: escribir el email y pedir el enlace.
  await page.getByLabel("Email").fill("ana@example.com");
  await page.getByRole("button", { name: "Enviar enlace de verificación" }).first().click();
  await expect(page.getByText("Revisa tu email")).toBeVisible();

  // El enlace real del emisor falso verifica la cuenta local.
  const url = linkFrom(await lastEmailTo(request, "ana@example.com"));
  expect((await request.get(url)).status()).toBe(200);
});
