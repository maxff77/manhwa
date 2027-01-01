import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { verifiedUser } from "./support/auth";
import { seedSeries } from "./support/seed";

const PASSWORD = "contrasena-larga-123";

/** Serie con vínculo a la Fuente falsa y cuatro Capítulos, uno por mes de 2026. */
async function serieConCapitulos() {
  const serie = await seedSeries();
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.seriesSource.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" },
  });
  const chapters = [];
  for (const n of [1, 2, 3, 4]) {
    chapters.push(
      await prisma.chapter.create({
        data: {
          seriesId: serie.id,
          sourceId: source.id,
          externalId: `capitulo-${n}`,
          number: n,
          publishedAt: new Date(`2026-0${n}-15T12:00:00.000Z`),
        },
      }),
    );
  }
  return { serie, source, chapters };
}

async function lectora(request: Parameters<typeof verifiedUser>[0]) {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  await verifiedUser(request, input);
  return prisma.user.findUniqueOrThrow({ where: { email: input.email } });
}

/** externalIds de los Capítulos Leídos del Usuario, ordenados. */
async function leidos(userId: string) {
  const rows = await prisma.chapterRead.findMany({
    where: { userId },
    select: { chapter: { select: { externalId: true } } },
  });
  return rows.map((row) => row.chapter.externalId).sort();
}

const readUrl = (externalId: string) =>
  `/api/series/academia-de-la-ascension/chapters/${externalId}/read`;

test("PUT read marca el Capítulo como Leído y repetirlo no duplica", async ({ request }) => {
  const user = await lectora(request);
  await serieConCapitulos();

  for (let i = 0; i < 2; i++) {
    const response = await request.put(readUrl("capitulo-2"));
    expect(response.status()).toBe(204);
  }

  expect(await leidos(user.id)).toEqual(["capitulo-2"]);
});

test("DELETE read desmarca el Capítulo y repetirlo sigue en 204", async ({ request }) => {
  const user = await lectora(request);
  await serieConCapitulos();
  expect((await request.put(readUrl("capitulo-2"))).status()).toBe(204);
  expect((await request.put(readUrl("capitulo-3"))).status()).toBe(204);

  for (let i = 0; i < 2; i++) {
    const response = await request.delete(readUrl("capitulo-2"));
    expect(response.status()).toBe(204);
  }

  expect(await leidos(user.id)).toEqual(["capitulo-3"]);
});

test("PUT read?previous=1 marca los anteriores, no el elegido ni los posteriores", async ({ request }) => {
  const user = await lectora(request);
  await serieConCapitulos();
  // Uno de los anteriores ya estaba Leído: no se duplica ni falla.
  expect((await request.put(readUrl("capitulo-2"))).status()).toBe(204);

  const response = await request.put(`${readUrl("capitulo-3")}?previous=1`);
  expect(response.status()).toBe(204);

  expect(await leidos(user.id)).toEqual(["capitulo-1", "capitulo-2"]);
});

test("read sin sesión 401; Serie inexistente o Capítulo de otra Serie 404, sin marcar nada", async ({
  request,
  browser,
}) => {
  const user = await lectora(request);
  const { source } = await serieConCapitulos();
  const otra = await seedSeries({ slug: "otra-serie", title: "Otra Serie", titleNormalized: "otra serie" });
  await prisma.chapter.create({
    data: { seriesId: otra.id, sourceId: source.id, externalId: "capitulo-9", number: 9 },
  });

  const noSerie = await request.put("/api/series/no-existe/chapters/capitulo-1/read");
  expect(noSerie.status()).toBe(404);
  expect(await noSerie.json()).toEqual({ error: "Serie inexistente" });

  expect((await request.delete("/api/series/no-existe/chapters/capitulo-1/read")).status()).toBe(404);

  for (const ajeno of [
    await request.put(readUrl("capitulo-9")),
    await request.put(`${readUrl("capitulo-9")}?previous=1`),
    await request.delete(readUrl("capitulo-9")),
  ]) {
    expect(ajeno.status()).toBe(404);
    expect(await ajeno.json()).toEqual({ error: "Capítulo no pertenece a la Serie" });
  }
  expect(await leidos(user.id)).toEqual([]);

  const anon = await browser.newContext();
  try {
    for (const url of [readUrl("capitulo-2"), `${readUrl("capitulo-3")}?previous=1`]) {
      const response = await anon.request.put(url);
      expect(response.status()).toBe(401);
      expect((await response.json()).error).toBeTruthy();
    }
    expect((await anon.request.delete(readUrl("capitulo-2"))).status()).toBe(401);
  } finally {
    await anon.close();
  }
  expect(await prisma.chapterRead.count()).toBe(0);
});

test("con sesión, la Serie marca y desmarca un Capítulo desde su menú", async ({ page }) => {
  await lectora(page.request);
  await serieConCapitulos();
  await page.goto("/series/academia-de-la-ascension");
  const casilla = page.getByTestId("capitulo-capitulo-2");
  await expect(casilla).toHaveAccessibleName("Capítulo 2 feb ’26");

  await page.getByRole("button", { name: "Acciones del Capítulo 2" }).click();
  await page.getByRole("menuitem", { name: "Marcar como leído" }).click();
  // Señal y texto: «Leído» ocupa la línea de la fecha, que queda para el lector de pantalla.
  await expect(casilla).toHaveAccessibleName(/^Capítulo 2 Leído\b.*feb ’26$/);
  await page.reload();
  await expect(casilla).toHaveAccessibleName(/^Capítulo 2 Leído\b.*feb ’26$/);

  await page.getByRole("button", { name: "Acciones del Capítulo 2" }).click();
  await page.getByRole("menuitem", { name: "Desmarcar como leído" }).click();
  await expect(casilla).toHaveAccessibleName("Capítulo 2 feb ’26");
});

test("«Marcar anteriores como leídos» confirma con los pendientes y desaparece al día", async ({ page }) => {
  await lectora(page.request);
  await serieConCapitulos();
  expect((await page.request.put(readUrl("capitulo-2"))).status()).toBe(204);
  await page.goto("/series/academia-de-la-ascension");
  const menu = (n: number) => page.getByRole("button", { name: `Acciones del Capítulo ${n}` });
  const anteriores = page.getByRole("menuitem", { name: "Marcar anteriores como leídos" });
  const dialogo = page.getByRole("alertdialog");

  // N cuenta solo los anteriores aún no Leídos: el 1 y el 3.
  await menu(4).click();
  await anteriores.click();
  await expect(dialogo.getByRole("heading")).toHaveText("¿Marcar 2 Capítulos como leídos?");
  await dialogo.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialogo).toBeHidden();
  await expect(page.getByTestId("capitulo-capitulo-1")).not.toHaveAccessibleName(/Leído/);

  await menu(4).click();
  await anteriores.click();
  await dialogo.getByRole("button", { name: "Marcar" }).click();
  await expect(dialogo).toBeHidden();
  for (const n of [1, 2, 3]) {
    await expect(page.getByTestId(`capitulo-capitulo-${n}`)).toHaveAccessibleName(/Leído/);
  }
  await expect(page.getByTestId("capitulo-capitulo-4")).not.toHaveAccessibleName(/Leído/);

  // Sin anteriores pendientes la acción no aparece; tampoco en el primer Capítulo.
  for (const n of [4, 1]) {
    await menu(n).click();
    await expect(page.getByRole("menuitem", { name: /como leído/ })).toBeVisible();
    await expect(anteriores).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
  }
});

test("el lector y el menú del Capítulo no ofrecen Descargar", async ({ page }) => {
  await lectora(page.request);
  await serieConCapitulos();
  await page.goto("/series/academia-de-la-ascension");
  await page.getByRole("button", { name: "Acciones del Capítulo 2" }).click();
  await expect(page.getByRole("menuitem", { name: "Marcar como leído" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Descarga|Descargar/ })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // El lector necesita Páginas para cargar el Capítulo.
  const dos = await prisma.chapter.findFirstOrThrow({ where: { externalId: "capitulo-2" } });
  await prisma.page.create({
    data: { chapterId: dos.id, position: 0, sourceUrl: "http://127.0.0.1:9/p0.png" },
  });
  await page.goto("/series/academia-de-la-ascension/capitulo/capitulo-2");
  await expect(page.getByTestId("lector-posicion")).toBeVisible();
  await expect(page.getByTestId("lector-descarga")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Descarga|Descargar/ })).toHaveCount(0);
});

test("sin sesión la lista de Capítulos no lleva menú ni marcas", async ({ page }) => {
  await serieConCapitulos();
  await page.goto("/series/academia-de-la-ascension");
  await expect(page.getByTestId("capitulo-capitulo-2")).toHaveAccessibleName("Capítulo 2 feb ’26");
  await expect(page.getByRole("button", { name: /^Acciones del Capítulo/ })).toHaveCount(0);
});
