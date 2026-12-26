import { createSerwistRoute } from "@serwist/turbopack";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

// Turbopack no admite plugins: el SW se sirve desde un Route Handler estático
// (@serwist/turbopack). Un solo segmento `[path]`: esbuild emite nombres planos
// (`sw.js`, `sw.js.map`), no rutas anidadas.
// Las dos páginas que el SW necesita precachear son estáticas pero no están en
// `.next/static`, así que entran a mano con revisión propia.
// ponytail: la revisión sale del TSX porque este módulo se evalúa ANTES de que
// Next prerenderice (medido: leer `.next/server/app/~offline.html` aquí da
// ENOENT y rompe el build). Techo: un cambio solo en dependencias no invalida
// el shell; si molesta, mover el hash a un paso post-build.
function shellRevision(page: string) {
  const source = readFileSync(`src/app/${page}/page.tsx`, "utf-8");
  return createHash("sha256").update(source).digest("hex").slice(0, 16);
}

/** El editor de Comentarios pesa más de 100 kB y publicar exige red: se descarga al tocarlo, no al instalar la app. */
const isEditor = (url: string) =>
  url.endsWith(".js") && readFileSync(url.replace(/^\/?_next/, ".next"), "utf-8").includes("ProseMirror-focused");

export const { dynamic, dynamicParams, revalidate, generateStaticParams, GET } =
  createSerwistRoute({
    swSrc: "src/app/sw.ts",
    // esbuild nativo instalado como devDependency; el wasm no hace falta.
    useNativeEsbuild: true,
    manifestTransforms: [(entries) => ({ manifest: entries.filter(({ url }) => !isEditor(url)), warnings: [] })],
    additionalPrecacheEntries: [
      { url: "/~offline", revision: shellRevision("/~offline") },
      { url: "/~reader", revision: shellRevision("/~reader") },
    ],
  });
