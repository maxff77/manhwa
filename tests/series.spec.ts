import sharp from "sharp";

import { prisma } from "../src/lib/db";
import { verifiedUser } from "./support/auth";
import { expect, test } from "./support/db";
import { seedSeries } from "./support/seed";

const ANA = { email: "ana@example.com", password: "contraseña-segura-1", username: "ana_lee" };

/**
 * Serie con vínculo a la Fuente falsa y dos Capítulos ya ingeridos por el
 * backfill, en enero y marzo. Mediodía UTC a mitad de mes: el mes no cambia
 * con la zona horaria del servidor (±12 h).
 */
async function serieConCapitulos() {
  const serie = await seedSeries({
    synopsis: "Una academia de magia.",
    genres: ["Acción", "Aventura"],
    authors: ["Autora Uno"],
    coverSourceUrl: "https://media.example/academia.webp",
  });
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.seriesSource.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" },
  });
  for (const [n, publishedAt] of [
    [1, "2026-01-15T12:00:00.000Z"],
    [2, "2026-03-15T12:00:00.000Z"],
  ] as const) {
    await prisma.chapter.create({
      data: {
        seriesId: serie.id,
        sourceId: source.id,
        externalId: `capitulo-${n}`,
        number: n,
        publishedAt: new Date(publishedAt),
      },
    });
  }
  return serie;
}

test("una Serie marcada responde 404 en su página (#44)", async ({ page, request }) => {
  await serieConCapitulos();
  await prisma.series.update({
    where: { slug: "academia-de-la-ascension" },
    data: { deletedAt: new Date() },
  });

  const response = await request.get("/series/academia-de-la-ascension");
  expect(response.status()).toBe(404);

  const nav = await page.goto("/series/academia-de-la-ascension");
  expect(nav?.status()).toBe(404);
  await expect(
    page.getByRole("heading", { level: 1, name: "Academia de la Ascensión" }),
  ).toHaveCount(0);
});

test("la página de Serie muestra sus campos y sus Capítulos, del más nuevo al más viejo", async ({ page, request }) => {
  await serieConCapitulos();

  const response = await request.get("/series/academia-de-la-ascension");
  expect(response.status()).toBe(200);

  await page.goto("/series/academia-de-la-ascension");
  await expect(
    page.getByRole("heading", { level: 1, name: "Academia de la Ascensión" }),
  ).toBeVisible();
  await expect(page.getByText("Una academia de magia.")).toBeVisible();
  await expect(page.getByText("En emisión")).toBeVisible();
  await expect(page.getByText("Acción", { exact: true })).toBeVisible();
  await expect(page.getByText("Aventura", { exact: true })).toBeVisible();

  // La cabecera lleva al primero y al último Capítulo.
  await expect(page.getByRole("link", { name: "Empezar a leer" })).toHaveAttribute(
    "href",
    "/series/academia-de-la-ascension/capitulo/capitulo-1",
  );
  await expect(page.getByRole("link", { name: "Último: Capítulo 2" })).toHaveAttribute(
    "href",
    "/series/academia-de-la-ascension/capitulo/capitulo-2",
  );

  const capitulos = page.getByRole("list", { name: "Capítulos" }).getByRole("link");
  await expect(capitulos).toHaveCount(2);
  await expect(capitulos.nth(0)).toContainText("Capítulo 2");
  await expect(capitulos.nth(0)).toHaveAttribute(
    "href",
    "/series/academia-de-la-ascension/capitulo/capitulo-2",
  );
  await expect(capitulos.nth(1)).toContainText("Capítulo 1");
  // Con dos Capítulos no hay tramos ni campo para ir a un número.
  await expect(page.getByRole("radiogroup", { name: "Tramos de Capítulos" })).toHaveCount(0);
  await expect(page.getByRole("searchbox")).toHaveCount(0);

  // El orden vive en la URL: se conserva al recargar.
  await page.getByRole("button", { name: "Orden: Recientes primero" }).click();
  await expect(page).toHaveURL(/orden=antiguos/);
  await expect(capitulos.nth(0)).toContainText("Capítulo 1");
  await page.reload();
  await expect(capitulos.nth(0)).toContainText("Capítulo 1");
  await expect(page.getByRole("button", { name: "Orden: Antiguos primero" })).toBeVisible();

  await page.getByRole("tab", { name: "Ficha" }).click();
  await expect(page.getByText("Autora Uno")).toBeVisible();
  await expect(page.getByText("Enero–marzo de 2026")).toBeVisible();
});

test("las pestañas llevan a los Comentarios y conservan lo escrito", async ({ page }) => {
  const serie = await serieConCapitulos();
  await verifiedUser(page.request, ANA);
  const user = await prisma.user.findUniqueOrThrow({ where: { email: ANA.email } });
  const comentario = await prisma.comment.create({
    data: { seriesId: serie.id, authorId: user.id, body: "Qué buen final." },
  });
  // Lo oculto no cuenta en la pestaña.
  await prisma.comment.create({
    data: { seriesId: serie.id, authorId: user.id, body: "Oculto.", status: "HIDDEN" },
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/series/academia-de-la-ascension");
  const pestana = page.getByRole("tab", { name: "Comentarios 1" });
  await pestana.click();
  await expect(page).toHaveURL(/#comentarios$/);
  await expect(page.getByText("Qué buen final.")).toBeInViewport();
  await expect(pestana).toBeInViewport();

  const caja = page.getByRole("region", { name: "Comentarios" }).getByRole("textbox").first();
  await caja.click();
  await page.keyboard.type("A medias");
  await page.getByRole("tab", { name: /^Capítulos/ }).click();
  await expect(page).not.toHaveURL(/#/);
  await expect(page.getByTestId("capitulo-capitulo-2")).toBeVisible();
  await expect(page.getByText("Qué buen final.")).toBeHidden();
  await pestana.click();
  await expect(page.getByRole("region", { name: "Comentarios" }).getByText("A medias")).toBeVisible();

  // El enlace de un aviso abre su pestaña, también al recargar.
  await page.goto("/");
  await page.goto(`/series/academia-de-la-ascension#comentario-${comentario.id}`);
  await expect(page.locator(`#comentario-${comentario.id}`)).toBeInViewport();
});

test("abrir el menú o un diálogo de un Comentario no esconde el Hilo ni mueve la página", async ({ page }) => {
  const serie = await seedSeries();
  await verifiedUser(page.request, ANA);
  const { id: authorId } = await prisma.user.findUniqueOrThrow({ where: { email: ANA.email } });
  await prisma.comment.create({ data: { seriesId: serie.id, authorId, body: "Sigo aquí" } });
  await page.goto(`/series/${serie.slug}#comentarios`);

  // Por CSS: con algo abierto encima, el resto de la página sale del árbol de accesibilidad.
  const boton = page.locator('button[aria-label^="Más acciones"]');
  await boton.scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => window.scrollY);
  await boton.click();
  await expect(async () => {
    const [b, m] = [await boton.boundingBox({ timeout: 500 }), await page.getByRole("menu").boundingBox({ timeout: 500 })];
    // Pegado al botón, por debajo o por encima; nunca en la esquina de la pantalla.
    expect(Math.min(Math.abs(m!.y - (b!.y + b!.height)), Math.abs(b!.y - (m!.y + m!.height)))).toBeLessThan(24);
  }).toPass({ timeout: 3000 });
  expect(await page.evaluate(() => window.scrollY)).toBe(scroll);

  await page.getByRole("menuitem", { name: "Eliminar" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expect(page.getByText("Sigo aquí")).toBeVisible();
});

test("la barra pegada y los menús toman el color de la portada, sin placas negras ni blancas", async ({ page }) => {
  const portada = await sharp({ create: { width: 230, height: 394, channels: 3, background: "#c86a1e" } }).png().toBuffer();
  await page.route("**/api/covers/**", (route) => route.fulfill({ body: portada, contentType: "image/png" }));
  const serie = await seedSeries({ coverSourceUrl: "https://media.example/academia.webp" });
  await verifiedUser(page.request, ANA);
  const { id: authorId } = await prisma.user.findUniqueOrThrow({ where: { email: ANA.email } });
  await prisma.comment.createMany({ data: Array.from({ length: 10 }, (_, i) => ({ seriesId: serie.id, authorId, body: `n.º ${i}` })) });
  /** Color medio (R, G, B) de un trozo de la pantalla. */
  const color = async (x: number, y: number, width: number, height: number) =>
    (await sharp(await page.screenshot({ clip: { x, y, width, height } })).stats()).channels.slice(0, 3).map((c) => c.mean);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/series/${serie.slug}#comentarios`);
  const barra = page.locator(".serie-bar");
  await expect(barra).toHaveAttribute("data-stuck", "true");
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(async () => {
      const { x, y, width } = (await barra.boundingBox())!;
      const [dentro, fuera] = [await color(x + width / 2, y + 3, 60, 5), await color(x + width + 30, y + 3, 30, 5)];
      expect(Math.max(...dentro.map((v, i) => Math.abs(v - fuera[i])))).toBeLessThan(6);
    }).toPass({ timeout: 5000 });

    await page.locator('button[aria-label^="Más acciones"]').nth(1).click();
    const menu = page.getByRole("menu");
    await expect(async () => {
      const { x, y, width, height } = (await menu.boundingBox())!;
      const tono = await color(x + width - 40, y + 8, 25, height - 16);
      // Un gris tiene los tres canales iguales.
      expect(Math.max(...tono) - Math.min(...tono)).toBeGreaterThan(8);
    }).toPass({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
  }
});

test("con más de 50 Capítulos hay tramos y se puede ir a un número", async ({ page }) => {
  const serie = await serieConCapitulos();
  const { sourceId } = await prisma.chapter.findFirstOrThrow({ where: { seriesId: serie.id } });
  await prisma.chapter.createMany({
    data: [...Array.from({ length: 118 }, (_, i) => i + 3), 60.5].map((number) => ({
      seriesId: serie.id,
      sourceId,
      externalId: `capitulo-${number}`,
      number,
    })),
  });

  await page.goto("/series/academia-de-la-ascension");
  const lista = page.getByRole("list", { name: "Capítulos" }).getByRole("link");
  await expect(lista).toHaveCount(20);
  await expect(lista.first()).toContainText("Capítulo 120");

  await page.getByRole("radio", { name: "100–51" }).click();
  await expect(lista).toHaveCount(51);
  await expect(lista.first()).toContainText("Capítulo 100");
  // Al volver del lector se cae en el mismo tramo.
  await page.reload();
  await expect(lista.first()).toContainText("Capítulo 100");

  const campo = page.getByRole("searchbox", { name: "Ir al Capítulo número" });
  await campo.fill("60");
  await expect(lista).toHaveCount(2);
  await campo.fill("999");
  await expect(page.getByText("No hay ningún Capítulo 999. El último es el 120.")).toBeVisible();
  await campo.fill("7");
  await expect(lista).toHaveCount(11);
  await campo.press("Enter");
  await expect(page).toHaveURL(/\/capitulo\/capitulo-7$/);
});

test("quien ya empezó ve «Continuar» con la misma regla que la home", async ({ page }) => {
  const serie = await serieConCapitulos();
  await verifiedUser(page.request, ANA);
  const user = await prisma.user.findUniqueOrThrow({ where: { email: ANA.email } });
  const [uno, dos] = await prisma.chapter.findMany({ where: { seriesId: serie.id }, orderBy: { number: "asc" } });
  await prisma.progress.create({ data: { userId: user.id, seriesId: serie.id, chapterId: uno.id, page: 3 } });

  await page.goto("/series/academia-de-la-ascension");
  const cabecera = page.locator("#contenido .serie-actions");
  await expect(cabecera.getByRole("link", { name: "Continuar: Capítulo 1" })).toHaveAttribute("href", /capitulo-1$/);
  await expect(page.getByTestId("capitulo-capitulo-1")).toContainText("Vas aquí");

  // Leído el 1, sigue el 2; que es el último y no se repite al lado.
  await prisma.chapterRead.create({ data: { userId: user.id, chapterId: uno.id } });
  await page.reload();
  await expect(cabecera.getByRole("link", { name: "Continuar: Capítulo 2" })).toHaveAttribute("href", /capitulo-2$/);
  await expect(cabecera.getByRole("link", { name: /^Último/ })).toHaveCount(0);

  // Al día: solo queda el último.
  await prisma.chapterRead.create({ data: { userId: user.id, chapterId: dos.id } });
  await page.reload();
  await expect(cabecera.getByRole("link", { name: "Último: Capítulo 2" })).toBeVisible();
  await expect(cabecera.getByRole("link", { name: /^Continuar/ })).toHaveCount(0);
});
