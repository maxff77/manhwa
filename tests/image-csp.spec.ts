import { expect, test } from "./support/db";

/**
 * Todas las imágenes salen de nuestro origen (#59, #61): la CSP ya no admite los
 * hosts de la Fuente, así que cualquier fuga al dominio original la bloquea el navegador.
 */
test("la CSP de imágenes solo admite nuestro origen, data: y blob:", async ({ request }) => {
  const response = await request.get("/");
  expect(response.status()).toBe(200);
  const csp = response.headers()["content-security-policy"] ?? "";
  const imgSrc = csp.split(";").find((d) => d.trim().startsWith("img-src")) ?? "";
  expect(imgSrc.trim().split(/\s+/).slice(1)).toEqual(["'self'", "data:", "blob:"]);
  expect(imgSrc).not.toContain("imagesolymp");
  expect(imgSrc).not.toContain("imolbl1");
});
