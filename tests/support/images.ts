import { createServer, type Server } from "node:http";

import sharp from "sharp";

/** PNG 1×1 transparente: fixture de Página servida en local, cero red externa (v1.md). */
const PNG_1x1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** Imagen vertical de bloques; `numero` cambia solo una esquina, como el número escrito en un anuncio. */
function blocks(seed: number, numero = 0) {
  const data = Buffer.alloc(64 * 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 64; x++) {
      const corner = x >= 56 && y >= 120;
      data[y * 64 + x] = corner ? numero * 80 : ((((x >> 3) + 1) * 73 + ((y >> 3) + 1) * 151) * seed) % 256;
    }
  }
  return sharp(data, { raw: { width: 64, height: 128, channels: 1 } }).png().toBuffer();
}

export interface ImageFixture {
  origin: string;
  /** URL de una Página; `fail` la hace responder 404 siempre. */
  url(path: string): string;
  close(): Promise<void>;
}

/**
 * Servidor estático local de imágenes para la suite del lector. Las rutas bajo
 * `/roto/` responden 404 para ejercitar el reintento y el placeholder; el resto
 * responde el PNG con CORS abierto para poder medir dimensiones naturales. Las
 * rutas bajo `/ancho/` responden una imagen horizontal (2×1); `/anuncio/1` y
 * `/anuncio/2` son el mismo anuncio con otro número y `/historia/` es otra imagen.
 */
export async function startImageFixture(port = 0): Promise<ImageFixture> {
  const wide = await sharp({ create: { width: 2, height: 1, channels: 3, background: "#fff" } })
    .png()
    .toBuffer();
  const ad1 = await blocks(1, 1);
  const ad2 = await blocks(1, 2);
  const story = await blocks(5);
  const server: Server = createServer((req, res) => {
    const path = req.url ?? "/";
    // Una Página rota responde 404 también con cache-buster: el reintento
    // automático falla y el lector debe mostrar el placeholder.
    if (path.startsWith("/roto/")) {
      res.writeHead(404, { "Access-Control-Allow-Origin": "*" });
      res.end();
      return;
    }
    // Las rutas bajo `/lento/` tardan 1,5 s: dejan una cola de Descargas en marcha el tiempo justo para cancelarla (#55).
    const delay = path.startsWith("/lento/") ? 1500 : 0;
    const body = path.startsWith("/ancho/")
      ? wide
      : path.startsWith("/anuncio/1")
        ? ad1
        : path.startsWith("/anuncio/2")
          ? ad2
          : path.startsWith("/historia/")
            ? story
            : PNG_1x1;
    setTimeout(() => {
      res.writeHead(200, {
        "Content-Type": "image/png",
        "Content-Length": String(body.length),
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-store",
      });
      res.end(body);
    }, delay);
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("El servidor de imágenes no expuso un puerto");
  }
  const origin = `http://127.0.0.1:${address.port}`;
  return {
    origin,
    url: (path: string) => `${origin}${path.startsWith("/") ? path : `/${path}`}`,
    close: async () => {
      // El navegador deja sockets keep-alive abiertos tras cargar las Páginas:
      // `close()` solo espera a que se cierren y el teardown del test colgaba
      // hasta el timeout de 30 s. Se cierran las conexiones activas primero.
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}