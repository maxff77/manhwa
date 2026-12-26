import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { ORIGIN, verifiedUser } from "./support/auth";
import { seedSeries } from "./support/seed";

const ANA = { email: "ana@example.com", password: "contrasena-larga-123", username: "ana_lectora", name: "Ana Privada" };

/** Usuarios que solo hacen falta como destinatarios: no inician sesión. */
const mencionables = (...usernames: string[]) =>
  prisma.user.createMany({
    data: usernames.map((username) => ({ id: username, username, name: username, email: `${username}@example.com` })),
  });

test("la sexta Mención distinta devuelve 400 TOO_MANY_MENTIONS (#78)", async ({ request }) => {
  const serie = await seedSeries();
  const url = `/api/series/${serie.id}/comments`;
  await verifiedUser(request, ANA);
  await mencionables("uno", "dos", "tres", "cuatro", "cinco", "seis");

  const sixth = await request.post(url, { data: { body: "@uno @dos @tres @cuatro @cinco @seis" } });
  expect(sixth.status()).toBe(400);
  expect(await sixth.json()).toEqual({ error: "TOO_MANY_MENTIONS" });

  // Cinco distintas caben aunque se repitan; un `@` sin Usuario no cuenta.
  const fifth = await request.post(url, { data: { body: "@uno @UNO @dos @tres @cuatro @cinco @nadie" } });
  expect(fifth.status()).toBe(201);
});

/** A quién y de qué tipo se avisó por un Comentario. */
const avisos = async (commentId: string) =>
  (await prisma.notification.findMany({ where: { commentId }, select: { type: true, user: { select: { username: true } } } }))
    .map((n) => `${n.type}:${n.user.username}`)
    .sort();

// Fuera de la ventana del límite de frecuencia (#72).
const envejecer = () => prisma.comment.updateMany({ data: { createdAt: new Date(Date.now() - 60_000 * 5) } });

test("una Mención notifica; a uno mismo no, y quien ya recibe REPLY no recibe MENTION (#78)", async ({ request }) => {
  const serie = await seedSeries();
  const url = `/api/series/${serie.id}/comments`;
  await verifiedUser(request, ANA);
  await mencionables("beto", "caro");

  const root = await (await request.post(url, { data: { body: "hola @Beto y @ana_lectora, escribe a x@caro.com" } })).json();
  expect(await avisos(root.id)).toEqual(["MENTION:beto"]);
  // Lo que se resalta: los mencionados que existen, también uno mismo.
  expect([...root.mentions].sort()).toEqual(["ana_lectora", "beto"]);

  await prisma.comment.update({ where: { id: root.id }, data: { authorId: "beto" } });
  await envejecer();
  const reply = await (await request.post(`/api/comments/${root.id}/replies`, { data: { body: "@beto @caro" } })).json();
  expect(await avisos(reply.id)).toEqual(["MENTION:caro", "REPLY:beto"]);

  const { items } = await (await request.get(url)).json();
  expect(items[0].replies[0].mentions.sort()).toEqual(["beto", "caro"]);
});

test("al editar solo se notifica a los username nuevos (#78)", async ({ request }) => {
  const serie = await seedSeries();
  await verifiedUser(request, ANA);
  await mencionables("beto", "caro");
  const { id } = await (await request.post(`/api/series/${serie.id}/comments`, { data: { body: "@beto" } })).json();
  // Si el aviso ya no está, editar no lo resucita: beto ya estaba mencionado.
  await prisma.notification.deleteMany();

  const edited = await request.patch(`/api/comments/${id}`, { data: { body: "@beto @caro" }, headers: ORIGIN });
  expect(edited.status()).toBe(200);
  expect((await edited.json()).mentions.sort()).toEqual(["beto", "caro"]);
  expect(await avisos(id)).toEqual(["MENTION:caro"]);

  // Quitar y volver a poner no duplica el aviso ni falla.
  await request.patch(`/api/comments/${id}`, { data: { body: "nadie" }, headers: ORIGIN });
  expect((await request.patch(`/api/comments/${id}`, { data: { body: "@caro" }, headers: ORIGIN })).status()).toBe(200);
  expect(await avisos(id)).toEqual(["MENTION:caro"]);
});

test("las sugerencias salen solo de los participantes del Hilo y exigen sesión (#78)", async ({ request, playwright, baseURL }) => {
  const serie = await seedSeries();
  const url = `/api/series/${serie.id}/participants`;
  const anon = await playwright.request.newContext({ baseURL });
  try {
    await verifiedUser(request, ANA);
    await mencionables("beto", "caro", "dani");
    await prisma.comment.createMany({
      data: [
        { seriesId: serie.id, authorId: "beto", body: "uno" },
        { seriesId: serie.id, authorId: "beto", body: "otra vez" },
        { id: "oculto", seriesId: serie.id, authorId: "caro", body: "oculto", status: "HIDDEN" },
        // Visible en sí, pero cuelga de una rama oculta.
        { seriesId: serie.id, authorId: "dani", body: "debajo", parentId: "oculto" },
      ],
    });
    await request.post(`/api/series/${serie.id}/comments`, { data: { body: "yo también" } });

    expect((await anon.get(url)).status()).toBe(401);
    // Ni quien consulta, ni quien solo tiene Comentarios ocultos o bajo una rama oculta.
    expect(await (await request.get(url)).json()).toEqual({ items: [{ username: "beto", image: null }] });
    expect((await request.get("/api/series/no-existe/participants")).status()).toBe(404);
    expect((await request.get("/api/chapters/no-existe/participants")).status()).toBe(404);
  } finally {
    await anon.dispose();
  }
});

test("al escribir @ se sugiere un participante y la Mención publicada se resalta (#78)", async ({ page }) => {
  const serie = await seedSeries();
  await mencionables("beto");
  await prisma.comment.create({ data: { seriesId: serie.id, authorId: "beto", body: "primero" } });
  await verifiedUser(page.request, ANA);
  await page.goto(`/series/${serie.slug}#comentarios`);

  const field = page.getByRole("textbox", { name: "Tu Comentario" });
  await field.pressSequentially("hola @Be");
  await expect(page.getByRole("option", { name: "@beto" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(field).toHaveText("hola @beto ", { useInnerText: true });
  await expect(field).toBeFocused();
  await field.pressSequentially("y @nadie");
  await page.getByRole("button", { name: "Publicar" }).click();

  // Solo se resalta el username que existe.
  await expect(page.locator("mark")).toHaveText(["@beto"]);
});
