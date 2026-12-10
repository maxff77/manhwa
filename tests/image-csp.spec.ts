import { expect, test } from "./support/db";

/**
 * La CSP de imágenes debe admitir el CDN que la Fuente usa HOY. Olympus migró
 * de `media.imagesolymp.xyz` (cert autofirmado, muerto) a `img.imolbl1.site`;
 * sin el host nuevo en `img-src` el navegador bloquea TODA portada y Página,
 * medido con Chromium: `requestfailed` con motivo `csp`. El lector hace hotlink
 * directo (image-pipeline.md), así que el host vivo tiene que estar permitido.
 */
test("la CSP permite el CDN de imágenes que sirve la Fuente", async ({ request }) => {
  const response = await request.get("/");
  expect(response.status()).toBe(200);
  const csp = response.headers()["content-security-policy"] ?? "";
  const imgSrc = csp.split(";").find((d) => d.trim().startsWith("img-src")) ?? "";
  expect(imgSrc).toContain("https://img.imolbl1.site");
});
