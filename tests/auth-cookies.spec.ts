import { getCookies } from "better-auth/cookies";

import { expect, test } from "./support/db";

/**
 * auth.md exige cookies `HttpOnly`, `Secure` y `SameSite=Lax` en producción.
 * El arnés corre sobre http, así que el atributo Secure no se puede observar
 * en una respuesta real: se afirma el contrato de la configuración con la URL
 * pública https, que es lo que decide el prefijo `__Secure-` y el atributo.
 */
test("con URL pública https la cookie de sesión es Secure, HttpOnly y SameSite=Lax", () => {
  const { sessionToken } = getCookies({
    baseURL: "https://manhwa.example",
    advanced: { useSecureCookies: true },
  });

  expect(sessionToken.name).toBe("__Secure-better-auth.session_token");
  expect(sessionToken.attributes.secure).toBe(true);
  expect(sessionToken.attributes.httpOnly).toBe(true);
  expect(sessionToken.attributes.sameSite).toBe("lax");
  expect(sessionToken.attributes.path).toBe("/");
});

test("sobre http la cookie no lleva Secure ni el prefijo __Secure-", () => {
  const { sessionToken } = getCookies({
    baseURL: "http://127.0.0.1:3100",
    advanced: { useSecureCookies: false },
  });

  expect(sessionToken.name).toBe("better-auth.session_token");
  expect(sessionToken.attributes.secure).toBe(false);
  expect(sessionToken.attributes.httpOnly).toBe(true);
  expect(sessionToken.attributes.sameSite).toBe("lax");
});

test("trustedOrigins acepta login desde cualquier puerto localhost", async () => {
  // El build de producción se prueba en un puerto distinto al dev server.
  // Sin trustedOrigins, Better Auth responde 403 INVALID_ORIGIN y el proxy
  // de Descargas devuelve 401: la lectura offline nunca arranca.
  const { auth } = await import("../src/lib/auth");
  const origins = (auth as unknown as { options: { trustedOrigins?: string[] | ((req?: Request) => Promise<string[]>) } }).options.trustedOrigins;
  expect(origins).toBeDefined();
  const list = typeof origins === "function" ? await origins() : origins ?? [];
  expect(list.some((o: string) => o.includes("localhost"))).toBe(true);
  expect(list.some((o: string) => o.includes("127.0.0.1"))).toBe(true);
  // Celular en la LAN: la IP cambia por DHCP, por eso se acepta el rango privado.
  expect(list).toContain("http://192.168.*.*:*");
  expect(list).toContain("http://10.*.*.*:*");
});

test("el login acepta un origen de la LAN y rechaza uno ajeno", async () => {
  const { auth } = await import("../src/lib/auth");
  const signIn = async (origin: string) =>
    (
      await auth.handler(
        new Request("http://127.0.0.1:3100/api/auth/sign-in/email", {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: origin },
          body: JSON.stringify({ email: "nadie@example.com", password: "contrasena-larga-123" }),
        }),
      )
    ).status;
  // Origen aceptado: llega a la logica de login (credenciales invalidas), no al 403.
  expect(await signIn("http://192.168.0.122:3002")).not.toBe(403);
  expect(await signIn("http://10.0.0.5:3000")).not.toBe(403);
  // Ajenos: INVALID_ORIGIN, incluido un dominio que imita el rango.
  expect(await signIn("http://evil.example")).toBe(403);
  expect(await signIn("http://192.168.evil.com:3002")).toBe(403);
});
