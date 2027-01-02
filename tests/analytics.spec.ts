import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";

import { devices, type Page } from "@playwright/test";

import { UMAMI_APP_URL, UMAMI_PORT, UMAMI_WEBSITE_ID } from "../playwright.config";
import { prisma } from "../src/lib/db";
import { verifiedUser } from "./support/auth";
import { expect, test } from "./support/db";
import { abrirDescargas, descargarCapitulo } from "./support/descargar";
import { startImageFixture, type ImageFixture } from "./support/images";
import { seedSeries } from "./support/seed";

// #116: con Umami configurado (segundo servidor de la app) las visitas salen sin datos personales.

type Sent = { type: string; payload: { url: string; referrer: string; title: string; website: string; name?: string; id?: string } };

const script = readFileSync("tests/support/umami-3.6.0-script.js");
let sent: Sent[] = [];
let umami: Server;

const READER = { email: "accion@example.com", password: "clave-larga-117", username: "accion117" };
const SLUG = "academia-de-la-ascension";

/** Serie con dos Capítulos de 30 Páginas servidas por el fixture local. */
async function serieLegible(images: ImageFixture) {
  const serie = await seedSeries();
  const source = await prisma.source.create({ data: { slug: "fake", name: "Fuente falsa" } });
  await prisma.seriesSource.create({ data: { seriesId: serie.id, sourceId: source.id, externalId: "academia" } });
  const chapters: Array<{ id: string }> = [];
  for (const n of [1, 2]) {
    const chapter = await prisma.chapter.create({
      data: { seriesId: serie.id, sourceId: source.id, externalId: `capitulo-${n}`, number: n },
    });
    await prisma.page.createMany({
      data: Array.from({ length: 30 }, (_, position) => ({
        chapterId: chapter.id,
        position,
        sourceUrl: images.url(`/academia/capitulo-${n}/${position}.png`),
      })),
    });
    chapters.push(chapter);
  }
  return { serie, chapters };
}

/** Umami falso: sirve el rastreador real y anota lo que recibe. */
function startUmami() {
  const server = createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "*");
    if (req.url === "/script.js") return res.setHeader("Content-Type", "text/javascript").end(script);
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      if (req.method === "POST") sent.push(JSON.parse(body));
      res.setHeader("Content-Type", "application/json").end("{}");
    });
  });
  return new Promise<Server>((resolve) => server.listen(UMAMI_PORT, "127.0.0.1", () => resolve(server)));
}

const urls = () => sent.map(({ payload }) => payload.url.replace(UMAMI_APP_URL, ""));

/** Espera las visitas y deja pasar el retardo del rastreador (300 ms) para cazar repetidas. */
async function expectVisits(page: Page, expected: string[]) {
  await expect.poll(urls).toEqual(expected);
  await page.waitForTimeout(800);
  expect(urls()).toEqual(expected);
}

test.describe("con Umami", () => {
  test.use({ baseURL: UMAMI_APP_URL });
  test.beforeAll(async () => {
    umami = await startUmami();
  });
  test.afterAll(() => {
    umami.closeAllConnections();
    umami.close();
  });
  test.beforeEach(() => {
    sent = [];
  });

  test("cada página se registra una vez, también al navegar dentro de la app", async ({ page }) => {
    await page.goto("/contacto");
    await expectVisits(page, ["/contacto"]);
    await page.getByRole("contentinfo").getByRole("link", { name: "Privacidad" }).click();
    await expectVisits(page, ["/contacto", "/privacidad"]);
    await page.goBack();
    await expectVisits(page, ["/contacto", "/privacidad", "/contacto"]);
    expect(sent.every(({ payload }) => payload.website === UMAMI_WEBSITE_ID)).toBe(true);
    // Cambiar solo el ancla o un parámetro que no es de campaña no es otra página.
    await page.evaluate(() => {
      history.replaceState(null, "", "/contacto?q=secreto");
      history.replaceState(null, "", "/contacto#seccion");
    });
    await expectVisits(page, ["/contacto", "/privacidad", "/contacto"]);
  });

  test("de la dirección solo quedan los utm_*, también como página de origen", async ({ page }) => {
    await page.goto("/restablecer?token=secreto&utm_source=correo");
    await expectVisits(page, ["/restablecer?utm_source=correo"]);
    await page.getByRole("contentinfo").getByRole("link", { name: "Privacidad" }).click();
    await expectVisits(page, ["/restablecer?utm_source=correo", "/privacidad"]);
    expect(sent[1].payload.referrer).toBe("/restablecer?utm_source=correo");
    await page.goto("/catalogo?q=busqueda-secreta", { referer: `${UMAMI_APP_URL}/restablecer?token=secreto` });
    await expect.poll(() => sent.length).toBe(3);
    expect(JSON.stringify(sent)).not.toContain("secreto");
    expect(JSON.stringify(sent)).not.toContain("secreta");
  });

  test("de un enlace compartido no salen su clave ni el nombre de la Colección", async ({ page }) => {
    await page.goto("/compartida/clave-del-enlace");
    await expectVisits(page, ["/compartida"]);
    expect(JSON.stringify(sent)).not.toContain("clave-del-enlace");
  });

  test("dos enlaces compartidos son dos visitas", async ({ page }) => {
    await page.goto("/compartida/clave-uno");
    await expectVisits(page, ["/compartida"]);
    await page.evaluate(() => history.pushState(null, "", "/compartida/clave-dos"));
    await expectVisits(page, ["/compartida", "/compartida"]);
    expect(JSON.stringify(sent)).not.toContain("clave-");
  });

  test("ni el texto de una Búsqueda como origen ni los parámetros de un origen externo", async ({ page }) => {
    await page.goto("/catalogo?q=busqueda-secreta", { referer: "http://otro.example/hilo?id=secreto&utm_medium=foro" });
    await expectVisits(page, ["/catalogo"]);
    expect(sent[0].payload.referrer).toBe("http://otro.example/hilo?utm_medium=foro");
    await page.getByRole("contentinfo").getByRole("link", { name: "Privacidad" }).click();
    await expectVisits(page, ["/catalogo", "/privacidad"]);
    expect(JSON.stringify(sent)).not.toContain("secret");
  });

  test("con sesión iniciada no salen el nombre, el email ni el identificador", async ({ page }) => {
    const user = { email: "visita@example.com", password: "clave-larga-116", username: "visitante116", name: "Nombre Visible" };
    await verifiedUser(page.request, user);
    const id = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
    await page.goto("/ajustes");
    await expectVisits(page, ["/ajustes"]);
    for (const secret of [user.email, user.username, user.name, id]) expect(JSON.stringify(sent)).not.toContain(secret);
  });

  test("un dispositivo excluido no envía nada", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("umami.disabled", "1"));
    const loaded = page.waitForResponse((res) => res.url().endsWith("/script.js"));
    await page.goto("/contacto");
    await loaded;
    await page.waitForTimeout(800);
    expect(sent).toEqual([]);
  });

  const events = () => sent.flatMap(({ payload }) => (payload.name ? [payload.name] : []));

  test("una Búsqueda se registra una vez y sin su texto", async ({ page }) => {
    await seedSeries();
    await page.goto("/catalogo");
    await expectVisits(page, ["/catalogo"]);
    const search = page.getByRole("searchbox", { name: "Buscar Series" });
    await search.fill("busqueda-secreta");
    await search.press("Enter");
    await expect(page).toHaveURL(/q=busqueda-secreta/);
    // Repetir Enter con el mismo texto no es otra Búsqueda.
    await search.press("Enter");
    await expect.poll(events).toEqual(["busqueda"]);
    await page.waitForTimeout(800);
    expect(events()).toEqual(["busqueda"]);
    expect(JSON.stringify(sent)).not.toContain("secreta");
  });

  /** Espera las acciones y deja pasar un margen para cazar repetidas. */
  async function expectEvents(page: Page, expected: string[]) {
    await expect.poll(events).toEqual(expected);
    await page.waitForTimeout(800);
    expect(events()).toEqual(expected);
  }

  test("una cuenta creada con email se registra una vez y sin sus datos", async ({ page }) => {
    await page.goto("/registro");
    await page.getByLabel("Email").fill(READER.email);
    await page.getByLabel("Nombre de usuario").fill(READER.username);
    await page.getByLabel("Contraseña", { exact: true }).fill(READER.password);
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await expect(page.getByRole("heading", { name: "Revisa tu email" })).toBeVisible();
    await expectEvents(page, ["cuenta-creada"]);
    for (const secret of [READER.email, READER.username]) expect(JSON.stringify(sent)).not.toContain(secret);
  });

  test("una cuenta creada con Google se registra una vez; volver a entrar no", async ({ page, context }) => {
    await page.goto("/entrar");
    await page.getByRole("button", { name: "Continuar con Google" }).click();
    await expect(page.getByRole("button", { name: "Saltar" })).toBeVisible();
    await expectEvents(page, ["cuenta-creada"]);
    await page.reload();
    await expectEvents(page, ["cuenta-creada"]);
    await context.clearCookies();
    await page.goto("/entrar");
    await page.getByRole("button", { name: "Continuar con Google" }).click();
    await expect(page.getByRole("button", { name: "Saltar" })).toBeVisible();
    await expectEvents(page, ["cuenta-creada"]);
  });

  test("un Seguimiento se registra una vez; dejar de seguir no", async ({ page }) => {
    await seedSeries();
    await verifiedUser(page.request, READER);
    await page.goto(`/series/${SLUG}`);
    const follow = page.getByTestId("seguir-serie");
    await follow.click();
    await expect(follow).toHaveText("Siguiendo");
    await expectEvents(page, ["seguimiento"]);
    await follow.click();
    await expect(follow).toHaveText("Seguir");
    await expectEvents(page, ["seguimiento"]);
  });

  test("una pestaña que aún muestra Seguir no repite el Seguimiento", async ({ page, context }) => {
    await seedSeries();
    await verifiedUser(page.request, READER);
    const stale = await context.newPage();
    await stale.goto(`/series/${SLUG}`);
    await page.goto(`/series/${SLUG}`);
    await page.getByTestId("seguir-serie").click();
    await expect(page.getByTestId("seguir-serie")).toHaveText("Siguiendo");
    await expectEvents(page, ["seguimiento"]);
    await stale.getByTestId("seguir-serie").click();
    await expect(stale.getByTestId("seguir-serie")).toHaveText("Siguiendo");
    await expectEvents(page, ["seguimiento"]);
  });

  test("un Capítulo empezado y terminado se registran una vez cada uno", async ({ page }) => {
    const images = await startImageFixture();
    try {
      await serieLegible(images);
      const go = async (pagina: number) => {
        await page.getByTestId(`pagina-${pagina}`).evaluate((el) => el.scrollIntoView());
        await expect(page.getByTestId("lector-posicion")).toContainText(`${pagina + 1}/30`);
      };
      await page.goto(`/series/${SLUG}/capitulo/capitulo-1`);
      await expect(page.getByTestId("lector-posicion")).toContainText("/30");
      await expectEvents(page, []);
      await go(12);
      await expectEvents(page, ["capitulo-empezado"]);
      await go(29);
      await expectEvents(page, ["capitulo-empezado", "capitulo-terminado"]);
      await go(5);
      await go(29);
      // Otro día (sin marcas), reabierto en la última Página: subir y bajar no es terminarlo de nuevo.
      await page.evaluate(() => {
        localStorage.removeItem("suki:lecturas");
        localStorage.removeItem("suki:terminados");
      });
      await page.reload();
      await expect(page.getByTestId("lector-posicion")).toContainText("30/30");
      await go(5);
      await go(29);
      await expectEvents(page, ["capitulo-empezado", "capitulo-terminado"]);
    } finally {
      await images.close();
    }
  });

  test.describe("Descargas", () => {
    test.use({ serviceWorkers: "allow" });

    test("una Descarga pedida se registra una vez", async ({ page }) => {
      const images = await startImageFixture();
      try {
        await serieLegible(images);
        await verifiedUser(page.request, READER);
        await page.goto("/");
        await page.evaluate(() => navigator.serviceWorker.ready);
        await descargarCapitulo(page, SLUG, "capitulo-1", 1);
        await expectEvents(page, ["descarga-pedida"]);
      } finally {
        await images.close();
      }
    });

    test("la Precarga automática no cuenta como Descarga pedida", async ({ page }) => {
      const images = await startImageFixture();
      try {
        const { serie, chapters } = await serieLegible(images);
        await verifiedUser(page.request, READER);
        const user = await prisma.user.findUniqueOrThrow({ where: { email: READER.email } });
        await prisma.progress.create({ data: { userId: user.id, seriesId: serie.id, chapterId: chapters[0].id, page: 2 } });
        await page.addInitScript(() => {
          localStorage.setItem("manhwa-preload", "1");
          Object.defineProperty(navigator, "connection", { value: { type: "wifi" }, configurable: true });
        });
        await page.goto("/");
        await expect
          .poll(() => page.evaluate(async () => (await (await caches.open("offline-pages")).keys()).length), { timeout: 20_000 })
          .toBe(30);
        await abrirDescargas(page);
        await expect(page.getByTestId("descarga-capitulo-2")).toContainText("Automática");
        await expectEvents(page, []);
      } finally {
        await images.close();
      }
    });
  });

  test.describe("en Android", () => {
    const { defaultBrowserType: _, ...pixel } = devices["Pixel 7"];
    test.use(pixel);

    test("la app instalada se registra una vez", async ({ page }) => {
      await page.goto("/contacto");
      await expectVisits(page, ["/contacto"]);
      await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
      await expectEvents(page, ["app-instalada"]);
    });
  });

  test("un dispositivo excluido no envía acciones", async ({ page }) => {
    await seedSeries();
    await page.addInitScript(() => localStorage.setItem("umami.disabled", "1"));
    const loaded = page.waitForResponse((res) => res.url().endsWith("/script.js"));
    await page.goto("/catalogo");
    await loaded;
    const search = page.getByRole("searchbox", { name: "Buscar Series" });
    await search.fill("academia");
    await search.press("Enter");
    await expect(page).toHaveURL(/q=academia/);
    await page.waitForTimeout(800);
    expect(sent).toEqual([]);
  });

  test("la CSP admite el origen de Umami", async ({ request }) => {
    const csp = (await request.get("/")).headers()["content-security-policy"];
    for (const directive of ["script-src", "connect-src"]) {
      expect(csp.split("; ").find((d) => d.startsWith(directive))).toContain(`http://127.0.0.1:${UMAMI_PORT}`);
    }
  });
});

test("con Umami caído la app funciona igual", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await page.goto(`${UMAMI_APP_URL}/contacto`);
  await page.getByRole("contentinfo").getByRole("link", { name: "Privacidad" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Privacidad" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("sin configurar no se carga ni se envía nada", async ({ page, request }) => {
  const external: string[] = [];
  page.on("request", (req) => {
    if (new URL(req.url()).port === String(UMAMI_PORT)) external.push(req.url());
  });
  await seedSeries();
  await page.goto("/catalogo");
  const search = page.getByRole("searchbox", { name: "Buscar Series" });
  await search.fill("academia");
  await search.press("Enter");
  await expect(page).toHaveURL(/q=academia/);
  await page.waitForLoadState("networkidle");
  expect(external).toEqual([]);
  expect((await (await request.get("/estadisticas")).text()).trim()).toBe("");
  expect((await request.get("/")).headers()["content-security-policy"]).not.toContain(String(UMAMI_PORT));
});

test("las respuestas de la API conservan los estilos en línea", async ({ request }) => {
  const csp = (await request.get("/api/health")).headers()["content-security-policy"];
  expect(csp).toContain("style-src 'self' 'unsafe-inline'");
});

test("la privacidad describe las estadísticas", async ({ page }) => {
  await page.goto("/privacidad");
  await expect(page.getByRole("heading", { name: "Estadísticas de visitas" })).toBeVisible();
  const main = page.getByRole("main");
  await expect(main).toContainText("sin cookies");
  await expect(main).toContainText("de un día a otro");
  await expect(main).toContainText("12 meses");
});
