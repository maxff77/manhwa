import { test as base, expect } from "@playwright/test";

import { prisma } from "../../src/lib/db";

export { expect };

/** Deja la base en un estado conocido: sin filas y sin tocar `_prisma_migrations`. */
export async function resetDb() {
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;

  if (tables.length === 0) {
    return;
  }

  const names = tables.map(({ tablename }) => `"${tablename}"`).join(", ");

  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${names} RESTART IDENTITY CASCADE`);
}

export const test = base.extend<{ cleanDb: void }>({
  cleanDb: [
    async ({ request, baseURL }, use) => {
      await resetDb();
      // Sin app corriendo (suite de ingesta: sin webServer ni baseURL) no hay
      // bandeja ni proveedor falso que limpiar.
      if (baseURL) {
        // La bandeja del emisor falso vive en el proceso de la app, no en la
        // base: truncar no la vacía y los emails del test anterior se mezclaban.
        await request.delete("/api/test/emails");
        // Igual con el perfil del proveedor OAuth falso (#27): sin limpiarlo,
        // un test hereda el email y el sub que fijó el anterior.
        await request.delete("/api/test/oauth");
        // Y con los envíos push capturados (#83).
        await request.delete("/api/test/pushes");
      }
      await use();
    },
    { auto: true },
  ],
});
