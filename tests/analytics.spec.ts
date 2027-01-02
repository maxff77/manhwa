import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";

import type { Page } from "@playwright/test";

import { UMAMI_APP_URL, UMAMI_PORT, UMAMI_WEBSITE_ID } from "../playwright.config";
import { verifiedUser } from "./support/auth";
import { expect, test } from "./support/db";

// #116: con Umami configurado (segundo servidor de la app) las visitas salen sin datos personales.

type Sent = { type: string; payload: { url: string; referrer: string; title: string; website: string; name?: string; id?: string } };

const script = readFileSync("tests/support/umami-3.6.0-script.js");
let sent: Sent[] = [];
let umami: Server;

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
  await page.goto("/contacto");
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
