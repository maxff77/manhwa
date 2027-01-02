import { createSerwistRoute } from "@serwist/turbopack";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

// Turbopack no admite plugins: el SW se sirve desde un Route Handler estático
// (@serwist/turbopack). Un solo segmento `[path]`: esbuild emite nombres planos
// (`sw.js`, `sw.js.map`), no rutas anidadas.
// Las páginas que el SW precachea son estáticas pero no están en `.next/static`,
// así que entran a mano con revisión propia. Su HTML nombra los chunks del build:
// la revisión incluye la lista entera, o un cambio en un componente dejaría el HTML
// viejo apuntando a chunks ya borrados.
// ponytail: se usa el TSX y no el HTML emitido porque este módulo se evalúa ANTES
// de que Next prerenderice (medido: leer `.next/server/app/~offline.html` aquí da
// ENOENT y rompe el build).
const SHELLS = ["~offline", "~reader", "descargas"];

function shellEntry(page: string, assets: string) {
  const source = readFileSync(`src/app/${page}/page.tsx`, "utf-8");
  // El layout es de servidor: cambiarlo no renombra chunks, pero sí cambia el HTML (#116).
  const layout = readFileSync("src/app/layout.tsx", "utf-8");
  const revision = createHash("sha256").update(source).update(layout).update(assets).digest("hex").slice(0, 16);
  return { url: `/${page}`, revision, size: 0 };
}

/** El editor de Comentarios pesa más de 100 kB y publicar exige red: se descarga al tocarlo, no al instalar la app. */
const isEditor = (url: string) =>
  url.endsWith(".js") && readFileSync(url.replace(/^\/?_next/, ".next"), "utf-8").includes("ProseMirror-focused");

export const { dynamic, dynamicParams, revalidate, generateStaticParams, GET } =
  createSerwistRoute({
    swSrc: "src/app/sw.ts",
    // esbuild nativo instalado como devDependency; el wasm no hace falta.
    useNativeEsbuild: true,
    manifestTransforms: [
      (entries) => {
        const assets = entries.filter(({ url }) => !isEditor(url));
        const names = assets.map(({ url }) => url).sort().join();
        return { manifest: [...assets, ...SHELLS.map((page) => shellEntry(page, names))], warnings: [] };
      },
    ],
  });
