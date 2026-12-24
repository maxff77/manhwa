import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineConfig, devices } from "@playwright/test";

const DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://manhwa:manhwa@localhost:5434/manhwa_test?schema=public";

process.env.DATABASE_URL = DATABASE_URL;

// Las imágenes de Comentarios van a disco en vez de R2: los tests miran el archivo.
process.env.COMMENT_IMAGES_DIR ??= join(tmpdir(), "suki-comment-images-test");

const PORT = 3100;
const BASE_URL = `http://127.0.0.1:${PORT}`;

// Better Auth firma los tokens de verificación con este secreto y arma los
// enlaces con BETTER_AUTH_URL: sin él los emails apuntarían a otro origen.
process.env.BETTER_AUTH_SECRET ??= "test-secret-de-32-caracteres-minimo-ok";
process.env.BETTER_AUTH_URL ??= BASE_URL;

export default defineConfig({
  testDir: "./tests",
  // El smoke contra Olympus (tests/smoke) usa red real y lo corre una persona:
  // nunca entra en la suite de la app ni en CI. La ingesta (tests/ingest) tiene
  // su propia config sin app levantada (#21).
  testIgnore: ["**/contract/**", "**/smoke/**", "**/ingest/**"],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  globalSetup: "./tests/global-setup.ts",
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    // El SW de #32 cachea Serie y Biblioteca con stale-while-revalidate: en la
    // suite eso sirve HTML de un test anterior (medido: «Leído» persistía tras
    // desmarcar, y Deshacer no devolvía la fila). Los tests de PWA abren su
    // propio contexto con serviceWorkers: "allow".
    serviceWorkers: "block",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run start -- -p ${PORT}`,
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DATABASE_URL,
      SOURCE_ADAPTER: "fake",
      // Listados de Páginas para probar la apertura real de un Capítulo (#85).
      FAKE_FIXTURES_FILE: "tests/support/fake-fixtures.json",
      BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
      BETTER_AUTH_URL: BASE_URL,
      EMAIL_SENDER: "fake",
      // Los envíos push se capturan en /api/test/pushes en vez de salir (#83).
      PUSH_SENDER: "fake",
      COMMENT_IMAGES_DIR: process.env.COMMENT_IMAGES_DIR,
      // Proveedor OAuth falso (#27): los callbacks recorren el camino real
      // de Better Auth contra un proveedor local servido por la propia app.
      OAUTH_PROVIDER: "fake",
      // VAPID para que /api/push/vapid sirva la clave pública y el cliente
      // pueda suscribirse en los tests de push (push-subscriptions, push-sw).
      // Se generan una vez con `npx web-push generate-vapid-keys`.
      VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY ?? "BFuv9bHD-ZhHGE0YHZLu9ONXXi1bbykinQDSn5eiUIXxRQ8F9bYWTppFXVt_yaGgq1Cgcc23WNggPNoz7fC3mPQ",
      VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY ?? "DBVZam_TT6cAjFXe76xaBlTfPmTyKjO9pVUNcsxn5ns",
      VAPID_SUBJECT: process.env.VAPID_SUBJECT ?? "mailto:test@example.com",
    },
  },
});
