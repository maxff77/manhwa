"use client";

import { createAuthClient } from "better-auth/client";
import { usernameClient } from "better-auth/client/plugins";

/**
 * Cliente de Better Auth para los formularios (#26). `displayUsername: false`
 * debe reflejar la opción del servidor o los tipos de sesión no coinciden.
 */
export const authClient = createAuthClient({
  plugins: [usernameClient({ displayUsername: false })],
});
