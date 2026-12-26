import { readdir, rename } from "node:fs/promises";
import { join } from "node:path";

import type { APIRequestContext } from "@playwright/test";
import sharp from "sharp";

import { prisma } from "../src/lib/db";
import { verifiedUser } from "./support/auth";
import { expect, test } from "./support/db";
import { seedSeries } from "./support/seed";

const ANA = { email: "ana@example.com", password: "contrasena-larga-123", username: "ana_lectora" };

const jpegGrande = () =>
  sharp({ create: { width: 2000, height: 1000, channels: 3, background: "#c00" } })
    .withExif({ IFD0: { Copyright: "ubicacion secreta" } })
    .jpeg()
    .toBuffer();

test("la Imagen adjunta se sirve como WebP de hasta 1600 px y sin EXIF (#81)", async ({ request }) => {
  const serie = await cuentaAntigua(request);

  const created = await request.post(`/api/series/${serie.id}/comments`, {
    multipart: {
      body: "mirad",
      spoiler: "true",
      image: { name: "grande.jpg", mimeType: "image/jpeg", buffer: await jpegGrande() },
    },
  });
  expect(created.status()).toBe(201);
  const { id, image } = await created.json();
  // El tamaño viaja con el nodo: el Hilo reserva el sitio antes de descargarla.
  expect(image).toEqual({ url: `/api/comments/${id}/image`, spoiler: true, width: 1600, height: 800 });

  const served = await request.get(image.url);
  expect(served.status()).toBe(200);
  expect(served.headers()["content-type"]).toBe("image/webp");
  const meta = await sharp(await served.body()).metadata();
  expect(meta).toMatchObject({ format: "webp", width: 1600, height: 800 });
  expect(meta.exif).toBeUndefined();
});

async function cuentaAntigua(request: APIRequestContext) {
  const serie = await seedSeries();
  await verifiedUser(request, ANA);
  await prisma.user.update({ where: { email: ANA.email }, data: { createdAt: new Date("2026-01-01") } });
  return serie;
}

const subir = (request: APIRequestContext, seriesId: string, buffer: Buffer) =>
  request.post(`/api/series/${seriesId}/comments`, {
    multipart: { body: "mirad", image: { name: "grande.jpg", mimeType: "image/jpeg", buffer } },
  });

const archivos = () => readdir(join(process.env.COMMENT_IMAGES_DIR!, "comments")).catch(() => [] as string[]);

test("solo se admite JPEG, PNG o WebP de hasta 5 MB (#81)", async ({ request }) => {
  const serie = await cuentaAntigua(request);
  const gif = await sharp({ create: { width: 2, height: 2, channels: 3, background: "#000" } }).gif().toBuffer();

  for (const [buffer, error] of [
    [gif, "INVALID_IMAGE"],
    [Buffer.from("no soy una imagen"), "INVALID_IMAGE"],
    [Buffer.alloc(5 * 1024 * 1024 + 1), "IMAGE_TOO_LARGE"],
  ] as const) {
    const response = await subir(request, serie.id, buffer);
    expect(response.status()).toBe(400);
    expect(await response.json()).toEqual({ error });
  }
  expect(await prisma.comment.count()).toBe(0);
});

test("una cuenta con menos de 24 h no adjunta imágenes (#81)", async ({ request }) => {
  const serie = await seedSeries();
  await verifiedUser(request, ANA);
  const response = await subir(request, serie.id, await jpegGrande());
  expect(response.status()).toBe(403);
  expect(await response.json()).toEqual({ error: "ACCOUNT_TOO_NEW" });
  expect(await prisma.comment.count()).toBe(0);
});

test("la undécima imagen del día devuelve 429 y no deja archivo (#81)", async ({ request }) => {
  const serie = await cuentaAntigua(request);
  const { id: authorId } = await prisma.user.findUniqueOrThrow({ where: { email: ANA.email } });
  // Eliminadas incluidas (sin `imageKey`): borrar no devuelve cupo.
  await prisma.comment.createMany({
    data: Array.from({ length: 10 }, () => ({
      seriesId: serie.id, authorId, body: "x", imageBytes: 1, createdAt: new Date(Date.now() - 7_200_000),
    })),
  });
  const antes = await archivos();
  const response = await subir(request, serie.id, await jpegGrande());
  expect(response.status()).toBe(429);
  expect(Number(response.headers()["retry-after"])).toBeGreaterThan(0);
  expect(await archivos()).toEqual(antes);
});

test("ocultar deja de servir la imagen, restaurar la devuelve y eliminar borra el archivo (#81)", async ({ request, playwright, baseURL }) => {
  const anon = await playwright.request.newContext({ baseURL });
  try {
    const serie = await cuentaAntigua(request);
    const { id, image } = await (await subir(request, serie.id, await jpegGrande())).json();
    const key = (await prisma.comment.findUniqueOrThrow({ where: { id } })).imageKey!;
    const existe = async () => (await archivos()).includes(key.split("/")[1]);
    const moderar = (action: string) => request.patch(`/api/comments/${id}/moderation`, { data: { action } });
    // Ana modera su propio Comentario: el anónimo es quien mira.
    await prisma.user.update({ where: { email: ANA.email }, data: { role: "MODERATOR" } });

    expect((await anon.get(image.url)).status()).toBe(200);
    expect((await moderar("hide")).status()).toBe(204);
    expect((await anon.get(image.url)).status()).toBe(404);
    expect((await moderar("restore")).status()).toBe(204);
    expect((await anon.get(image.url)).status()).toBe(200);
    expect(await existe()).toBe(true);

    expect((await request.delete(`/api/comments/${id}`)).status()).toBe(204);
    expect((await anon.get(image.url)).status()).toBe(404);
    expect(await existe()).toBe(false);
  } finally {
    await anon.dispose();
  }
});

test("PNG y WebP valen, el animado no, y la imagen de una Respuesta sigue la visibilidad de la rama (#81)", async ({ request, playwright, baseURL }) => {
  const anon = await playwright.request.newContext({ baseURL });
  try {
    const serie = await cuentaAntigua(request);
    const liso = (background: string) => sharp({ create: { width: 4, height: 4, channels: 3, background } });
    const adjunto = (buffer: Buffer) => ({ multipart: { body: "mirad", image: { name: "a", mimeType: "image/png", buffer } } });
    // Fuera de la ventana del límite de frecuencia (#72).
    const envejecer = () => prisma.comment.updateMany({ data: { createdAt: new Date(Date.now() - 7_200_000) } });

    const padre = await request.post(`/api/series/${serie.id}/comments`, adjunto(await liso("#000").png().toBuffer()));
    expect(padre.status()).toBe(201);
    const { id } = await padre.json();
    await envejecer();
    const respuesta = await request.post(`/api/comments/${id}/replies`, adjunto(await liso("#fff").webp().toBuffer()));
    expect(respuesta.status()).toBe(201);
    const { image } = await respuesta.json();

    const frames = await Promise.all(["#000", "#fff"].map((color) => liso(color).png().toBuffer()));
    const animado = await sharp(frames, { join: { animated: true } }).webp().toBuffer();
    const rechazado = await request.post(`/api/series/${serie.id}/comments`, adjunto(animado));
    expect(await rechazado.json()).toEqual({ error: "INVALID_IMAGE" });

    const { id: userId } = await prisma.user.update({ where: { email: ANA.email }, data: { role: "MODERATOR" } });
    const moderar = (action: string) => request.patch(`/api/comments/${id}/moderation`, { data: { action } });
    const estado = async () => (await anon.get(image.url)).status();

    expect(await estado()).toBe(200);
    expect((await moderar("hide")).status()).toBe(204);
    expect(await estado()).toBe(404);
    expect((await moderar("restore")).status()).toBe(204);
    expect(await estado()).toBe(200);
    expect((await request.post(`/api/moderation/users/${userId}/comments-block`, { data: { reason: "spam" } })).status()).toBe(204);
    expect(await estado()).toBe(404);
  } finally {
    await anon.dispose();
  }
});

test("más de una imagen, o un campo image que no es un archivo, se rechaza (#81)", async ({ request }) => {
  const serie = await cuentaAntigua(request);
  const png = new File([new Uint8Array(await jpegGrande())], "a.jpg", { type: "image/jpeg" });

  for (const images of [[png, png], ["no soy un archivo"]]) {
    const form = new FormData();
    form.append("body", "mirad");
    for (const image of images) form.append("image", image);
    const response = await request.post(`/api/series/${serie.id}/comments`, { multipart: form });
    expect(response.status()).toBe(400);
    expect(await response.json()).toEqual({ error: "INVALID_IMAGE" });
  }
  expect(await prisma.comment.count()).toBe(0);
});

test("en la página de la Serie se adjunta una imagen con spoiler, borrosa hasta pulsarla (#82)", async ({ page }) => {
  const serie = await cuentaAntigua(page.request);
  await page.goto(`/series/${serie.slug}#comentarios`);
  const hilo = page.getByRole("region", { name: "Comentarios" });

  await hilo.getByRole("textbox", { name: "Tu Comentario" }).fill("mirad");
  await hilo.locator("input[type=file]").setInputFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: await jpegGrande() });
  await expect(hilo.getByAltText("Vista previa de a.jpg")).toBeVisible();
  await hilo.getByText("Tapar como spoiler").click();
  await expect(hilo.getByRole("switch", { name: "Tapar como spoiler" })).toBeChecked();
  await hilo.getByRole("button", { name: "Publicar" }).click();

  const imagen = hilo.getByAltText("Imagen adjunta de @ana_lectora");
  await expect(imagen).toHaveJSProperty("naturalWidth", 1600);
  await expect(imagen).toHaveCSS("filter", /blur/);
  await hilo.getByRole("button", { name: "Mostrar imagen con spoiler" }).click();
  await expect(imagen).not.toHaveCSS("filter", /blur/);

  // Ya destapada, pulsarla la abre a pantalla completa; ahí se amplía y se cierra.
  await hilo.getByRole("button", { name: "Ampliar: Imagen adjunta de @ana_lectora" }).click();
  const visor = page.getByRole("dialog", { name: "Imagen adjunta de @ana_lectora" });
  const ancho = () => visor.getByRole("img").evaluate((img) => (img as HTMLImageElement).offsetWidth);
  await expect(visor.getByRole("img")).toBeVisible();
  const ajustada = await ancho();
  await visor.getByRole("button", { name: "Ampliar la imagen" }).click();
  expect(await ancho()).toBeGreaterThan(ajustada * 2);
  await page.keyboard.press("Escape");
  await expect(visor).toHaveCount(0);
  await expect(imagen).toBeVisible();
});

test("una imagen guardada sin su tamaño se ve y se abre igual", async ({ page }) => {
  const serie = await cuentaAntigua(page.request);
  const { id } = await (await page.request.post(`/api/series/${serie.id}/comments`, {
    multipart: { body: "mirad", image: { name: "a.jpg", mimeType: "image/jpeg", buffer: await jpegGrande() } },
  })).json();
  // Como las anteriores a guardar el tamaño en el nombre: la API no lo da.
  const { imageKey } = await prisma.comment.findUniqueOrThrow({ where: { id } });
  const dir = process.env.COMMENT_IMAGES_DIR!;
  const vieja = imageKey!.replace(/-\d+x\d+(?=\.webp$)/, "");
  await rename(join(dir, imageKey!), join(dir, vieja));
  await prisma.comment.update({ where: { id }, data: { imageKey: vieja } });

  await page.goto(`/series/${serie.slug}#comentarios`);
  const hilo = page.getByRole("region", { name: "Comentarios" });
  await hilo.getByRole("button", { name: "Ampliar: Imagen adjunta de @ana_lectora" }).click();
  const imagen = page.getByRole("dialog").getByRole("img");
  await expect(imagen).toHaveJSProperty("naturalWidth", 1600);
  await expect.poll(() => imagen.evaluate((img) => (img as HTMLImageElement).offsetWidth / (img as HTMLImageElement).offsetHeight)).toBeCloseTo(2, 1);
});

test("una cuenta con menos de 24 h lee por qué no puede adjuntar y conserva el borrador (#82)", async ({ page }) => {
  const serie = await seedSeries();
  await verifiedUser(page.request, ANA);
  await page.goto(`/series/${serie.slug}#comentarios`);
  const hilo = page.getByRole("region", { name: "Comentarios" });
  const texto = hilo.getByRole("textbox", { name: "Tu Comentario" });

  await texto.fill("mirad");
  await hilo.locator("input[type=file]").setInputFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: await jpegGrande() });
  await hilo.getByRole("button", { name: "Publicar" }).click();

  await expect(hilo.getByRole("alert")).toHaveText("Podrás adjuntar imágenes cuando tu cuenta cumpla 24 h.");
  await expect(texto).toHaveText("mirad");
  await hilo.getByRole("button", { name: "Quitar" }).click();
  await hilo.getByRole("button", { name: "Publicar" }).click();
  await expect(hilo.getByRole("article").getByText("mirad")).toBeVisible();
});
