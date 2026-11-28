import { headers } from "next/headers";

import { auth } from "@/lib/auth";

/**
 * Sesión validada en el servidor (#26). Las páginas protegidas redirigen a
 * login y las APIs de dominio responden 401 con esto; la cookie sola no basta.
 */
export async function getSession() {
  return auth.api.getSession({ headers: await headers() });
}
