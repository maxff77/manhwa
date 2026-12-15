import type { Page } from "@playwright/test";

import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { verifiedUser } from "./support/auth";

const PASSWORD = "contrasena-larga-123";
const ANA = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };

/** Entra por el formulario: la sesión del navegador es otra que la del contexto `request`. */
async function entrar(page: Page) {
  await page.goto("/entrar");
  await page.getByLabel("Email").fill(ANA.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(sesionIniciada(page)).toBeVisible();
}

/**
 * Señal de sesión iniciada en la barra: el enlace a Ajustes nombrado con el
 * Usuario. La barra densa ya no pinta «@nombre» como texto (solo la inicial),
 * así que el nombre accesible del enlace es lo que identifica la sesión.
 */
function sesionIniciada(page: Page) {
  return page.getByRole("banner").getByRole("link", { name: `Ajustes de ${ANA.username}` });
}

/** Abre el diálogo de borrado: el email y la contraseña se piden dentro. */
async function abrirBorrado(page: Page) {
  await page.getByRole("button", { name: "Borrar mi cuenta" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

test("Ajustes exige sesión: un visitante va a Entrar", async ({ page }) => {
  await page.goto("/ajustes");
  await expect(page).toHaveURL(/\/entrar\?next=/);
});

test("Ajustes muestra la cuenta, cómo se entra y este dispositivo", async ({ page, request }) => {
  await verifiedUser(request, ANA);
  await entrar(page);

  await page.goto("/ajustes");
  const cuenta = page.getByRole("region", { name: "Tu cuenta" });
  await expect(cuenta.getByText("@ana_lectora")).toBeVisible();
  await expect(cuenta.getByText(ANA.email)).toBeVisible();
  await expect(cuenta.getByText("Contraseña", { exact: true })).toBeVisible();
  // La sesión del navegador (Chromium) y la del contexto `request`.
  const sesiones = page.getByRole("region", { name: "Sesiones" });
  await expect(sesiones.getByRole("listitem")).toHaveCount(2);
  await expect(sesiones.getByRole("listitem").first()).toContainText(/Chrome en .+Este dispositivo/);
});

test("desde Ajustes se cierra la sesión de este dispositivo y la barra vuelve a Entrar", async ({ page, request }) => {
  await verifiedUser(request, ANA);
  await entrar(page);

  await page.goto("/ajustes");
  await expect(page.getByRole("heading", { name: "Ajustes" })).toBeVisible();
  // exact: las filas de otros dispositivos se llaman «Cerrar sesión en …».
  await page.getByRole("button", { name: "Cerrar sesión", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: "Entrar" })).toBeVisible();
  // Solo cae esta: la del contexto `request` sigue viva.
  expect(await request.get("/api/auth/get-session").then((r) => r.json())).not.toBeNull();
});

test("cerrar sesión da de baja la suscripción push del dispositivo (alerts.md §Suscripciones)", async ({ page, request }) => {
  await verifiedUser(request, ANA);
  const user = await prisma.user.findUniqueOrThrow({ where: { email: ANA.email } });
  await entrar(page);

  // La baja lee el endpoint del navegador (`getRegistration()` →
  // `pushManager.getSubscription()`). El arnés bloquea los SW y Chromium
  // headless no tiene servicio push real, así que nunca habría suscripción que
  // dar de baja. Se sustituye ese par de APIs por la suscripción sembrada: lo
  // que se prueba es que el cliente pide el DELETE ANTES del signOut.
  const endpoint = "https://push.example/ana-portatil";
  await prisma.pushSubscription.create({
    data: { userId: user.id, endpoint, p256dh: "clave-publica", auth: "secreto" },
  });

  await page.goto("/ajustes");
  await page.evaluate((ep) => {
    Object.defineProperty(navigator.serviceWorker, "getRegistration", {
      configurable: true,
      value: async () => ({
        pushManager: {
          getSubscription: async () => ({ endpoint: ep, unsubscribe: async () => true }),
        },
      }),
    });
  }, endpoint);

  await page.getByRole("button", { name: "Cerrar sesión", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);

  // El unsubscribe va ANTES del signOut: después el DELETE respondería 401 y
  // el endpoint seguiría apuntando a esta cuenta.
  await expect
    .poll(() => prisma.pushSubscription.count({ where: { userId: user.id } }))
    .toBe(0);
});

test("Ajustes ofrece reintentar las Alertas y explica por qué este navegador no las admite", async ({ page, request }) => {
  await verifiedUser(request, ANA);
  await entrar(page);

  await page.goto("/ajustes");
  const alertas = page.getByRole("region", { name: "Alertas" });
  await expect(alertas).toBeVisible();
  // Este archivo hereda el arnés de la app: binario headless por defecto y sin
  // `permissions: ["notifications"]`, así que `Notification.requestPermission()`
  // responde «denied» y el cliente corta ANTES de registrar el SW. Se afirma el
  // motivo exacto, no solo «hay un aviso»: así el test dice qué rama recorrió.
  await alertas.getByRole("button", { name: "Activar Alertas en este dispositivo" }).click();
  await expect(alertas.getByRole("alert")).toContainText(
    "Este navegador tiene bloqueadas las Alertas",
  );
});

test("desde Ajustes se cierra una sesión concreta y esta sigue viva", async ({ page, request }) => {
  await verifiedUser(request, ANA);
  await entrar(page);

  await page.goto("/ajustes");
  const sesiones = page.getByRole("region", { name: "Sesiones" });
  await sesiones.getByRole("button", { name: /^Cerrar sesión en / }).click();
  await expect(page.getByText(/^Sesión cerrada en /)).toBeVisible();
  await expect(sesiones.getByRole("listitem")).toHaveCount(1);
  expect(await request.get("/api/auth/get-session").then((r) => r.json())).toBeNull();
  await expect(sesionIniciada(page)).toBeVisible();
});

test("desde Ajustes se cierran las demás sesiones y esta sigue viva", async ({ page, request }) => {
  await verifiedUser(request, ANA);
  await entrar(page);

  await page.goto("/ajustes");
  await page.getByRole("button", { name: "Cerrar las demás sesiones" }).click();
  await expect(page.getByText("Las demás sesiones quedaron cerradas")).toBeVisible();
  // La sesión del navegador sobrevive; la del contexto `request` cayó.
  expect(await request.get("/api/auth/get-session").then((r) => r.json())).toBeNull();
  await expect(sesionIniciada(page)).toBeVisible();
});

test("borrar la cuenta pide email y contraseña en un diálogo antes de borrar", async ({ page, request }) => {
  await verifiedUser(request, ANA);
  await entrar(page);

  await page.goto("/ajustes");
  // auth.md: la UI pide escribir el email y la contraseña.
  const dialog = await abrirBorrado(page);
  await dialog.getByLabel("Confirma tu email").fill(ANA.email);
  await dialog.getByLabel("Confirma tu contraseña", { exact: true }).fill(PASSWORD);
  await dialog.getByRole("button", { name: "Borrar definitivamente" }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: "Entrar" })).toBeVisible();
});

test("cancelar el diálogo de borrado no borra la cuenta", async ({ page, request }) => {
  await verifiedUser(request, ANA);
  await entrar(page);

  await page.goto("/ajustes");
  const dialog = await abrirBorrado(page);
  await dialog.getByLabel("Confirma tu email").fill(ANA.email);
  await dialog.getByRole("button", { name: "Cancelar" }).click();

  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Ajustes" })).toBeVisible();
  await expect(sesionIniciada(page)).toBeVisible();
});

test("borrar con un email que no es el de la cuenta no llega al servidor", async ({ page, request }) => {
  await verifiedUser(request, ANA);
  await entrar(page);

  await page.goto("/ajustes");
  const dialog = await abrirBorrado(page);
  await dialog.getByLabel("Confirma tu email").fill("otro@example.com");
  await dialog.getByLabel("Confirma tu contraseña", { exact: true }).fill(PASSWORD);
  await dialog.getByRole("button", { name: "Borrar definitivamente" }).click();

  // El error sale dentro del diálogo, que sigue abierto.
  await expect(dialog.getByText("Escribe el email de tu cuenta para confirmar.")).toBeVisible();
  expect(await prisma.user.count({ where: { email: ANA.email } })).toBe(1);
});

test("borrar con contraseña incorrecta muestra el error y no borra", async ({ page, request }) => {
  await verifiedUser(request, ANA);
  await entrar(page);

  await page.goto("/ajustes");
  const dialog = await abrirBorrado(page);
  await dialog.getByLabel("Confirma tu email").fill(ANA.email);
  await dialog.getByLabel("Confirma tu contraseña", { exact: true }).fill("incorrecta-999");
  // La contraseña solo la valida el servidor.
  await dialog.getByRole("button", { name: "Borrar definitivamente" }).click();
  await expect(dialog.getByText("Contraseña incorrecta.")).toBeVisible();
  expect(await prisma.user.count({ where: { email: ANA.email } })).toBe(1);
});

/** Deja la cuenta como solo OAuth y su sesión con la antigüedad indicada. */
async function oauthConSesionDe(email: string, dias: number) {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  await prisma.account.deleteMany({ where: { userId: user.id, providerId: "credential" } });
  await prisma.account.create({
    data: { id: `oauth-${user.id}`, userId: user.id, providerId: "google", accountId: `google-${user.id}` },
  });
  await prisma.session.updateMany({
    where: { userId: user.id },
    data: { createdAt: new Date(Date.now() - dias * 24 * 60 * 60 * 1000) },
  });
  return user;
}

test("una cuenta solo OAuth con sesión vieja ve SESSION_EXPIRED y no se borra", async ({ page, request }) => {
  await verifiedUser(request, ANA);
  await entrar(page);

  // La sesión del navegador pasa a tener dos días: freshAge (1 día) ya no la cubre.
  const user = await oauthConSesionDe(ANA.email, 2);

  await page.goto("/ajustes");
  const dialog = await abrirBorrado(page);
  await dialog.getByLabel("Confirma tu email").fill(ANA.email);
  await dialog.getByRole("button", { name: "Borrar definitivamente" }).click();

  await expect(
    dialog.getByText("Tu sesión es demasiado antigua para borrar la cuenta. Vuelve a entrar e inténtalo de nuevo."),
  ).toBeVisible();
  expect(await prisma.user.count({ where: { id: user.id } })).toBe(1);
});

test("una cuenta solo OAuth no ve el campo de contraseña y se borra con sesión fresca", async ({ page, request }) => {
  await verifiedUser(request, ANA);
  await entrar(page);

  // Sin cuenta credential no hay contraseña que pedir: basta la sesión fresca.
  const user = await oauthConSesionDe(ANA.email, 0);

  await page.goto("/ajustes");
  await expect(page.getByRole("button", { name: "Crear contraseña" })).toBeVisible();
  const dialog = await abrirBorrado(page);
  await expect(dialog.getByLabel("Confirma tu contraseña", { exact: true })).toHaveCount(0);
  await dialog.getByLabel("Confirma tu email").fill(ANA.email);
  await dialog.getByRole("button", { name: "Borrar definitivamente" }).click();

  await expect(page).toHaveURL(/\/$/);
  expect(await prisma.user.count({ where: { id: user.id } })).toBe(0);
});
