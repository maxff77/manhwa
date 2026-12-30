import type { Page } from "@playwright/test";

import { verifiedUser } from "./support/auth";
import { expect, test } from "./support/db";
import { seedSeries } from "./support/seed";

const ANA = { email: "ana@example.com", password: "contrasena-larga-123", username: "ana_lectora" };
const SERIE = "/series/academia-de-la-ascension";

/** Cada control visible de la barra, con su caja en pantalla. */
async function controles(page: Page) {
  const found = await page.getByRole("banner").locator("a:visible, button:visible").all();
  return Promise.all(
    found.map(async (control) => ({
      name: (await control.getAttribute("aria-label")) ?? (await control.innerText()),
      box: (await control.boundingBox())!,
    })),
  );
}

/** Los pares que se pisan y los controles que se salen del viewport. */
async function colisiones(page: Page, width: number) {
  const all = await controles(page);
  const fallos: string[] = [];
  for (const [i, a] of all.entries()) {
    if (a.box.x < 0 || a.box.x + a.box.width > width) fallos.push(`«${a.name}» fuera del viewport`);
    for (const b of all.slice(i + 1)) {
      const x = Math.min(a.box.x + a.box.width, b.box.x + b.box.width) - Math.max(a.box.x, b.box.x);
      const y = Math.min(a.box.y + a.box.height, b.box.y + b.box.height) - Math.max(a.box.y, b.box.y);
      if (x > 0.5 && y > 0.5) fallos.push(`«${a.name}» pisa «${b.name}»`);
    }
  }
  return fallos;
}

for (const conSesion of [false, true]) {
  test(`en móvil los controles de la barra caben sin pisarse, ${conSesion ? "con" : "sin"} sesión`, async ({ page }) => {
    await seedSeries();
    if (conSesion) await verifiedUser(page.request, ANA);
    const banner = page.getByRole("banner");

    for (const width of [320, 360, 390, 640]) {
      await page.setViewportSize({ width, height: 740 });
      for (const path of ["/", "/biblioteca", SERIE]) {
        await page.goto(path);
        if (conSesion) {
          await expect(banner.getByRole("button", { name: /^Notificaciones/ })).toBeVisible();
          await expect(banner.getByRole("link", { name: `Ajustes de ${ANA.username}` })).toBeVisible();
        }
        expect(await colisiones(page, width), `${path} a ${width}px`).toEqual([]);
      }
    }
  });
}

test("volver y Biblioteca conservan su nombre aunque en móvil se vean como icono", async ({ page }) => {
  await seedSeries();
  const banner = page.getByRole("banner");
  // Volver va antes que la navegación: es el primer «Catálogo» de la barra.
  const volver = banner.getByRole("link", { name: "Catálogo", exact: true }).first();
  const biblioteca = banner.getByRole("link", { name: "Biblioteca", exact: true });

  // [ancho, texto a la vista de volver, texto a la vista de Biblioteca]
  for (const [width, textoVolver, textoBiblioteca] of [
    [320, "", ""],
    [360, "", "Biblioteca"],
    [639, "", "Biblioteca"],
    [640, "Catálogo", "Biblioteca"],
  ] as const) {
    await page.setViewportSize({ width, height: 740 });
    await page.goto(SERIE);
    await expect(volver).toHaveAttribute("href", "/catalogo");
    await expect(volver).toHaveText(textoVolver, { useInnerText: true });
    await expect(biblioteca).toHaveText(textoBiblioteca, { useInnerText: true });
  }
});

test("con sesión el tema se cambia en Ajustes y se conserva al recargar", async ({ page }) => {
  await verifiedUser(page.request, ANA);
  await page.emulateMedia({ colorScheme: "light" });
  const fondo = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const tema = page.getByRole("region", { name: "Tema" });
  const oscuro = tema.getByRole("radio", { name: "Oscuro" });

  await page.goto("/ajustes");
  await expect(page.getByRole("banner").getByRole("button", { name: /tema/i })).toHaveCount(0);
  await expect(tema.getByRole("radio", { name: "Claro" })).toBeChecked();
  const claro = await fondo();

  await tema.getByText("Oscuro", { exact: true }).click();
  await expect(oscuro).toBeChecked();
  await expect.poll(fondo).not.toBe(claro);
  const fondoOscuro = await fondo();

  await page.reload();
  await expect(oscuro).toBeChecked();
  expect(await fondo()).toBe(fondoOscuro);
});

test("sin sesión el botón de tema sigue en la barra", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const banner = page.getByRole("banner");
  await banner.getByRole("button", { name: "Usar tema oscuro" }).click();
  await expect(banner.getByRole("button", { name: "Usar tema claro" })).toBeVisible();
});
