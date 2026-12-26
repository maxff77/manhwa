import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { AwsClient } from "aws4fetch";
import sharp from "sharp";

export const IMAGE_TYPE = "image/webp";
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/**
 * La Imagen adjunta tal como viaja en el nodo de un Comentario (#81). El tamaño va en el nombre del
 * archivo (`…-900x1200.webp`): el Hilo le reserva el sitio y no salta al cargarla.
 */
export const imageOf = (row: { id: string; imageKey: string | null; imageSpoiler: boolean }) => {
  if (!row.imageKey) return null;
  const [, width, height] = /-(\d+)x(\d+)\.webp$/.exec(row.imageKey) ?? [];
  return {
    url: `/api/comments/${encodeURIComponent(row.id)}/image`,
    spoiler: row.imageSpoiler,
    // Las subidas antes de guardar el tamaño no lo traen.
    ...(width && { width: Number(width), height: Number(height) }),
  };
};

/**
 * Reencodea a WebP de hasta 1600 px por lado, o null si no es un JPEG, PNG o WebP fijo.
 * El formato se lee del contenido, no del `Content-Type` que declara el cliente.
 * sharp no copia el EXIF; `rotate` aplica antes su orientación.
 */
export async function reencode(file: Blob) {
  try {
    const image = sharp(Buffer.from(await file.arrayBuffer()));
    const { format, pages = 1 } = await image.metadata();
    if (!["jpeg", "png", "webp"].includes(format ?? "") || pages > 1) return null;
    return await image
      .rotate()
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .webp()
      .toBuffer({ resolveWithObject: true });
  } catch {
    return null;
  }
}

/** `COMMENT_IMAGES_DIR` guarda en disco (desarrollo y tests); sin ella manda R2. */
async function r2(key: string, init: RequestInit) {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET } = process.env;
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET) throw new Error("R2 sin configurar");
  const client = new AwsClient({ accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY, service: "s3", region: "auto" });
  const response = await client.fetch(`https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${R2_BUCKET}/${key}`, init);
  if (!response.ok && response.status !== 404) throw new Error(`R2 respondió ${response.status}`);
  return response;
}

const local = (key: string) => process.env.COMMENT_IMAGES_DIR && join(process.env.COMMENT_IMAGES_DIR, key);

export async function putImage({ data, info }: { data: Buffer; info: { width: number; height: number } }) {
  const key = `comments/${randomUUID()}-${info.width}x${info.height}.webp`;
  const path = local(key);
  if (path) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
  } else {
    const response = await r2(key, { method: "PUT", body: new Uint8Array(data), headers: { "Content-Type": IMAGE_TYPE } });
    if (!response.ok) throw new Error("R2 no guardó la imagen");
  }
  return key;
}

/** El archivo, o null si ya no está. */
export async function getImage(key: string) {
  const path = local(key);
  if (path) return readFile(path).then((data) => new Uint8Array(data), () => null);
  const response = await r2(key, { method: "GET" });
  return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
}

export async function removeImage(key: string) {
  const path = local(key);
  if (path) await rm(path, { force: true });
  else await r2(key, { method: "DELETE" });
}
