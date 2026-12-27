import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { expect, test } from "@playwright/test";
import { build } from "esbuild";

test.use({ serviceWorkers: "allow" });

// En `next dev` el worker se compila sin lista de precache (#83): si no arranca,
// no hay suscripción push. Se compila el worker así y se registra de verdad.
test("el service worker arranca sin lista de precache, como en desarrollo", async ({ page }) => {
  const { outputFiles } = await build({
    entryPoints: ["src/app/sw.ts"],
    bundle: true,
    write: false,
    format: "esm",
    define: { "self.__SW_MANIFEST": "undefined", "process.env.NODE_ENV": '"development"' },
  });
  const server = createServer((request, response) => {
    const isWorker = request.url === "/sw.js";
    response.setHeader("Content-Type", isWorker ? "application/javascript" : "text/html");
    response.end(isWorker ? outputFiles[0].text : "<!doctype html>");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
    const result = await page.evaluate(async () => {
      try {
        await navigator.serviceWorker.register("/sw.js", { type: "module" });
        await navigator.serviceWorker.ready;
        return "activo";
      } catch (error) {
        return (error as Error).message;
      }
    });
    expect(result).toBe("activo");
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
