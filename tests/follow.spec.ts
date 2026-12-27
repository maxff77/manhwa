import { prisma } from "../src/lib/db";
import { expect, test } from "./support/db";
import { lastEmailTo, linkFrom, signUp, verifiedUser } from "./support/auth";
import { seedSeries } from "./support/seed";

const PASSWORD = "contrasena-larga-123";

/** Serie con vínculo a la Fuente falsa, como la ingesta la deja. */
async function serieConVinculo() {
  const serie = await seedSeries();
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" }});
  const link = await prisma.seriesSource.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" },
  });
  return { serie, link };
}

async function seguidora(request: Parameters<typeof verifiedUser>[0]) {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  await verifiedUser(request, input);
  return prisma.user.findUniqueOrThrow({ where: { email: input.email } });
}

const followUrl = (slug: string) => `/api/series/${slug}/follow`;

test("PUT follow crea el Seguimiento con alertas por defecto y sondea la Fuente ya", async ({ request }) => {
  const user = await seguidora(request);
  const { serie, link } = await serieConVinculo();

  const response = await request.put(followUrl(serie.slug), { data: {} });
  expect(response.status()).toBe(204);

  const follow = await prisma.follow.findUniqueOrThrow({
    where: { userId_seriesId: { userId: user.id, seriesId: serie.id } },
  });
  expect(follow.alerts).toBe(true);

  // alerts.md: al crear con alertas, la primera revisión es inmediata.
  const after = await prisma.seriesSource.findUniqueOrThrow({ where: { id: link.id } });
  expect(after.nextCheckAt).not.toBeNull();
  expect(Math.abs(after.nextCheckAt!.getTime() - Date.now())).toBeLessThan(60_000);
});

test("PUT follow sin alerts no cambia las alertas existentes ni reprograma el sondeo", async ({ request }) => {
  const user = await seguidora(request);
  const { serie, link } = await serieConVinculo();

  // El Usuario ya sigue la Serie con las alertas apagadas y un sondeo futuro.
  const future = new Date(Date.now() + 6 * 60 * 60_000);
  await prisma.follow.create({ data: { userId: user.id, seriesId: serie.id, alerts: false } });
  await prisma.seriesSource.update({ where: { id: link.id }, data: { nextCheckAt: future } });

  const response = await request.put(followUrl(serie.slug), { data: {} });
  expect(response.status()).toBe(204);

  const follow = await prisma.follow.findUniqueOrThrow({
    where: { userId_seriesId: { userId: user.id, seriesId: serie.id } },
  });
  expect(follow.alerts).toBe(false);
  const after = await prisma.seriesSource.findUniqueOrThrow({ where: { id: link.id } });
  expect(after.nextCheckAt?.getTime()).toBe(future.getTime());
});

test("PUT follow con alerts explícito las cambia sin duplicar el Seguimiento", async ({ request }) => {
  const user = await seguidora(request);
  const { serie } = await serieConVinculo();

  for (const alerts of [true, false, true]) {
    const response = await request.put(followUrl(serie.slug), { data: { alerts } });
    expect(response.status()).toBe(204);
    const follow = await prisma.follow.findUniqueOrThrow({
      where: { userId_seriesId: { userId: user.id, seriesId: serie.id } },
    });
    expect(follow.alerts).toBe(alerts);
  }
  expect(await prisma.follow.count({ where: { userId: user.id } })).toBe(1);
});

test("DELETE follow deja de seguir y repetirlo sigue en 204", async ({ request }) => {
  const user = await seguidora(request);
  const { serie } = await serieConVinculo();

  expect((await request.put(followUrl(serie.slug), { data: {} })).status()).toBe(204);
  for (let i = 0; i < 2; i++) {
    expect((await request.delete(followUrl(serie.slug))).status()).toBe(204);
  }
  expect(await prisma.follow.count({ where: { userId: user.id } })).toBe(0);
});

test("PUT follow con alerts no booleano devuelve 400 y no crea nada", async ({ request }) => {
  const user = await seguidora(request);
  const { serie, link } = await serieConVinculo();

  for (const alerts of ["true", 1, null]) {
    const response = await request.put(followUrl(serie.slug), { data: { alerts } });
    expect(response.status()).toBe(400);
    expect((await response.json()).error).toBeTruthy();
  }
  expect(await prisma.follow.count({ where: { userId: user.id } })).toBe(0);
  const after = await prisma.seriesSource.findUniqueOrThrow({ where: { id: link.id } });
  expect(after.nextCheckAt).toBeNull();
});

test("follow sobre una Serie inexistente devuelve 404 JSON", async ({ request, browser }) => {
  await seguidora(request);
  expect((await request.put(followUrl("no-existe"), { data: {} })).status()).toBe(404);
  expect((await request.delete(followUrl("no-existe"))).status()).toBe(404);

  // Sin sesión: 401 JSON también en DELETE, nunca un redirect.
  const anon = await browser.newContext();
  try {
    const response = await anon.request.delete(followUrl("no-existe"));
    expect(response.status()).toBe(401);
    expect((await response.json()).error).toBeTruthy();
  } finally {
    await anon.close();
  }
});

/** Registra y verifica abriendo el enlace real del email en el navegador. */
async function seguidoraEnNavegador(
  page: import("@playwright/test").Page,
  request: import("@playwright/test").APIRequestContext,
) {
  const input = { email: "ana@example.com", password: PASSWORD, username: "ana_lectora" };
  expect((await signUp(request, input)).status()).toBe(200);
  const url = linkFrom(await lastEmailTo(request, input.email));
  expect((await page.goto(url))?.status()).toBe(200);
  return prisma.user.findUniqueOrThrow({ where: { email: input.email } });
}

test("un visitante ve Seguir como invitación a Entrar que vuelve a la Serie", async ({ page }) => {
  const { serie } = await serieConVinculo();
  await page.goto(`/series/${serie.slug}`);
  const seguir = page.getByTestId("seguir-serie");
  await expect(seguir).toHaveText("Seguir");
  await expect(seguir).toHaveAttribute("href", `/entrar?next=/series/${serie.slug}`);
  await seguir.click();
  await expect(page.getByRole("heading", { level: 1, name: "Entrar" })).toBeVisible();
});

test("el Usuario sigue la Serie desde su página y el botón pasa a Siguiendo", async ({ page }) => {
  const user = await seguidoraEnNavegador(page, page.request);
  const { serie } = await serieConVinculo();
  await page.goto(`/series/${serie.slug}`);

  const seguir = page.getByTestId("seguir-serie");
  await expect(seguir).toHaveText("Seguir");
  await seguir.click();

  // El estado lo resuelve el servidor tras el refresh: no es optimista.
  await expect(seguir).toHaveText("Siguiendo");
  const follow = await prisma.follow.findUniqueOrThrow({
    where: { userId_seriesId: { userId: user.id, seriesId: serie.id } },
  });
  expect(follow.alerts).toBe(true);
  await expect(page.getByRole("switch", { name: "Alertas de Capítulos nuevos" })).toBeChecked();
});

test("el Usuario apaga las alertas desde el interruptor y lo ve apagado al recargar", async ({ page }) => {
  const user = await seguidoraEnNavegador(page, page.request);
  const { serie } = await serieConVinculo();
  await prisma.follow.create({ data: { userId: user.id, seriesId: serie.id } });
  await page.goto(`/series/${serie.slug}`);

  const alertas = page.getByRole("switch", { name: "Alertas de Capítulos nuevos" });
  await expect(alertas).toBeChecked();
  // El input real del Switch está recortado (13 px, clip: inset(50%)); Playwright
  // no lo clica por actionability. La pista visible (.switch__control) sí recibe
  // el clic y dispara onChange del componente controlado.
  await page.locator(".switch__control").click();
  await expect(alertas).not.toBeChecked();

  // El interruptor es optimista: la UI cambia al instante pero la escritura en
  // la base tarda lo que tarde el fetch + router.refresh(). Esperar a que la
  // fila refleje el cambio antes de afirmarlo.
  await expect
    .poll(async () => {
      const row = await prisma.follow.findUnique({
        where: { userId_seriesId: { userId: user.id, seriesId: serie.id } },
      });
      return row?.alerts ?? null;
    })
    .toBe(false);

  // El estado viene del servidor: recargar no lo devuelve a encendido.
  await page.reload();
  await expect(page.getByRole("switch", { name: "Alertas de Capítulos nuevos" })).not.toBeChecked();
});

test("si no se puede guardar el interruptor de Alertas, avisa y vuelve a como estaba", async ({ page }) => {
  const user = await seguidoraEnNavegador(page, page.request);
  const { serie } = await serieConVinculo();
  await prisma.follow.create({ data: { userId: user.id, seriesId: serie.id } });
  await page.route("**/api/series/*/follow", (route) => route.fulfill({ status: 500 }));
  await page.goto(`/series/${serie.slug}`);

  const alertas = page.getByRole("switch", { name: "Alertas de Capítulos nuevos" });
  await expect(alertas).toBeChecked();
  await page.locator(".switch__control").click();

  await expect(page.getByText("No se pudo guardar el cambio. Inténtalo de nuevo.")).toBeVisible();
  await expect(alertas).toBeChecked();
});

test("sin conexión, el interruptor de Alertas avisa y la página no se recarga", async ({ page }) => {
  const user = await seguidoraEnNavegador(page, page.request);
  const { serie } = await serieConVinculo();
  await prisma.follow.create({ data: { userId: user.id, seriesId: serie.id } });
  await page.goto(`/series/${serie.slug}`);

  const alertas = page.getByRole("switch", { name: "Alertas de Capítulos nuevos" });
  await expect(alertas).toBeChecked();
  await page.context().setOffline(true);
  await page.locator(".switch__control").click();

  const aviso = page.getByText("No se pudo guardar el cambio. Inténtalo de nuevo.");
  await expect(aviso).toBeVisible();
  // Una recarga completa llegaría después del aviso y se lo llevaría.
  await page.waitForTimeout(2000);
  await expect(aviso).toBeVisible();
  await expect(alertas).toBeChecked();
});

test("la página explica las Alertas antes del clic en Seguir (alerts.md §Permiso)", async ({ page }) => {
  await seguidoraEnNavegador(page, page.request);
  const { serie } = await serieConVinculo();
  await page.goto(`/series/${serie.slug}`);

  // La explicación corta va ANTES del diálogo del navegador: sin ella el
  // permiso llegaba sin contexto al primer clic.
  await expect(
    page.getByText("Al seguir, este dispositivo te avisa de los Capítulos nuevos"),
  ).toBeVisible();
});

test("un alta de suscripción rechazada avisa y no deshace el Seguimiento", async ({ page }) => {
  const user = await seguidoraEnNavegador(page, page.request);
  const { serie } = await serieConVinculo();

  // El arnés bloquea los SW y Chromium headless no tiene servicio push real,
  // así que el camino natural corta antes del POST. Se sustituyen las tres
  // APIs que lo preceden para que el cliente llegue al alta y reciba el 500:
  // permiso concedido, registro con worker activo y suscripción del navegador.
  await page.addInitScript(() => {
    Object.defineProperty(Notification, "permission", { configurable: true, get: () => "granted" });
    Object.defineProperty(navigator.serviceWorker, "getRegistration", {
      configurable: true,
      value: async () => ({
        active: { state: "activated" },
        pushManager: {
          getSubscription: async () => ({
            toJSON: () => ({
              endpoint: "https://push.example/ana-portatil",
              keys: { p256dh: "clave-publica", auth: "secreto" },
            }),
          }),
        },
      }),
    });
  });
  await page.route("**/api/push/subscriptions", (route) =>
    route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"caído"}' }),
  );
  await page.goto(`/series/${serie.slug}`);
  const alta = page.waitForResponse((r) => r.url().includes("/api/push/subscriptions"));
  await page.getByTestId("seguir-serie").click();
  expect((await alta).status()).toBe(500);

  // Sin comprobar `response.ok` el cliente decía «suscrito» con un 500 y el
  // dispositivo nunca recibía nada. El aviso debe salir; el Seguimiento queda.
  // El `router.refresh()` posterior puede repintar la página: el localizador
  // se reevalúa en cada reintento, así que no se ancla a un nodo concreto.
  await expect(page.getByRole("status")).toContainText("No se pudo activar", { timeout: 15_000 });
  await expect
    .poll(() => prisma.follow.count({ where: { userId: user.id, seriesId: serie.id } }))
    .toBe(1);
});

test("el Usuario deja de seguir desde la página y el botón vuelve a Seguir", async ({ page }) => {
  const user = await seguidoraEnNavegador(page, page.request);
  const { serie } = await serieConVinculo();
  await prisma.follow.create({ data: { userId: user.id, seriesId: serie.id } });
  await page.goto(`/series/${serie.slug}`);

  const seguir = page.getByTestId("seguir-serie");
  await expect(seguir).toHaveText("Siguiendo");
  await seguir.click();
  await expect(seguir).toHaveText("Seguir");
  await expect(page.getByRole("switch", { name: "Alertas de Capítulos nuevos" })).toHaveCount(0);

  await expect
    .poll(() => prisma.follow.count({ where: { userId: user.id, seriesId: serie.id } }))
    .toBe(0);
});

test("un visitante en /biblioteca ve la invitación a Entrar", async ({ page }) => {
  await page.goto("/biblioteca");
  await expect(page.getByRole("heading", { level: 1, name: "Biblioteca" })).toBeVisible();
  // La barra también ofrece «Entrar» (sin next): el de la invitación es el del contenido.
  const entrar = page.locator("#contenido").getByRole("link", { name: "Entrar", exact: true });
  await expect(entrar).toHaveAttribute("href", "/entrar?next=/biblioteca");
});

test("la Biblioteca vacía invita a explorar el Catálogo", async ({ page }) => {
  await seguidoraEnNavegador(page, page.request);
  await seedSeries();
  await page.goto("/biblioteca");

  await expect(page.getByText("Aún no sigues ninguna Serie")).toBeVisible();
  const explorar = page.locator("#contenido").getByRole("link", { name: "Explorar el Catálogo" });
  await expect(explorar).toHaveAttribute("href", "/catalogo");
});

test("la Biblioteca lista los Seguimientos con su Progreso y enlaza a cada Serie", async ({ page }) => {
  const user = await seguidoraEnNavegador(page, page.request);
  const { serie } = await serieConVinculo();
  const source = await prisma.source.findUniqueOrThrow({ where: { slug: "fake" } });
  const chapter = await prisma.chapter.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "capitulo-7", number: 7 },
  });
  // Una segunda Serie seguida, sin Progreso: también aparece.
  const otra = await seedSeries({ slug: "otra-serie", title: "Otra Serie", titleNormalized: "otra serie" });
  await prisma.follow.createMany({
    data: [
      { userId: user.id, seriesId: serie.id },
      { userId: user.id, seriesId: otra.id },
    ],
  });
  await prisma.progress.create({
    data: { userId: user.id, seriesId: serie.id, chapterId: chapter.id, page: 4 },
  });

  await page.goto("/biblioteca");
  await expect(page.getByText("Aún no sigues ninguna Serie")).toHaveCount(0);

  const tarjeta = page.getByTestId(`biblioteca-${serie.slug}`);
  await expect(tarjeta).toHaveAttribute("href", `/series/${serie.slug}`);
  await expect(tarjeta).toContainText("Academia de la Ascensión");
  await expect(tarjeta).toContainText("Capítulo 7");

  const sinProgreso = page.getByTestId(`biblioteca-${otra.slug}`);
  await expect(sinProgreso).toHaveAttribute("href", `/series/${otra.slug}`);
  await expect(sinProgreso).not.toContainText("Capítulo");
});

test("una Serie marcada no se lista en Seguimientos y su Progreso sigue en la base (#44)", async ({ page }) => {
  const user = await seguidoraEnNavegador(page, page.request);
  const { serie } = await serieConVinculo();
  const source = await prisma.source.findUniqueOrThrow({ where: { slug: "fake" } });
  const chapter = await prisma.chapter.create({
    data: { seriesId: serie.id, sourceId: source.id, externalId: "capitulo-7", number: 7 },
  });
  const otra = await seedSeries({ slug: "otra-serie", title: "Otra Serie", titleNormalized: "otra serie" });
  await prisma.follow.createMany({
    data: [
      { userId: user.id, seriesId: serie.id },
      { userId: user.id, seriesId: otra.id },
    ],
  });
  await prisma.progress.create({
    data: { userId: user.id, seriesId: serie.id, chapterId: chapter.id, page: 4 },
  });
  // La fusión de duplicados la retiró: el Seguimiento y el Progreso quedan.
  await prisma.series.update({ where: { id: serie.id }, data: { deletedAt: new Date() } });

  await page.goto("/biblioteca");
  await expect(page.getByTestId(`biblioteca-${serie.slug}`)).toHaveCount(0);
  await expect(page.getByTestId(`biblioteca-${otra.slug}`)).toBeVisible();

  // Nada se destruyó: si la Serie vuelve, todo reaparece.
  expect(await prisma.follow.count({ where: { userId: user.id, seriesId: serie.id } })).toBe(1);
  expect(
    await prisma.progress.findUniqueOrThrow({
      where: { userId_seriesId: { userId: user.id, seriesId: serie.id } },
    }),
  ).toMatchObject({ chapterId: chapter.id, page: 4 });
});
