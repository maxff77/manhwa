"use client";

/**
 * Descargas manuales (#34, offline-pwa.md). Estado local del dispositivo:
 * el manifiesto por Capítulo vive en IndexedDB y los bytes de cada Página en
 * Cache Storage bajo `/api/offline/pages/<pageId>` (el proxy de solo streaming
 * evita el padding de cuota de las respuestas opacas). No hay tabla en el
 * servidor ni estado sincronizado entre dispositivos.
 *
 * ponytail: la cola corre con la app abierta (Background Sync no existe en iOS
 * ni Firefox); un Capítulo a la vez, 4 Páginas en paralelo. Precarga automática
 * y evicción por cuota quedan fuera de #34.
 */

export interface DownloadPage {
  id: string;
  position: number;
}

export type DownloadState = "pendiente" | "descargando" | "listo" | "desactualizado" | "error";

export interface DownloadRecord {
  chapterId: string;
  slug: string;
  externalId: string;
  seriesTitle: string;
  number: number;
  pages: DownloadPage[];
  state: DownloadState;
  /** Páginas ya guardadas en Cache Storage. */
  done: number;
  /** Bytes reales medidos del cuerpo de cada respuesta. */
  bytes: number;
  /** Manual (petición explícita) o automática (Precarga, aún no construida). */
  origin: "manual" | "auto";
  updatedAt: number;
}

const DB_NAME = "manhwa-downloads";
const STORE = "chapters";
export const PAGES_CACHE = "offline-pages";
/** Clave estable por Página: un cambio de IMAGE_MODE no invalida lo descargado. */
export const pageKey = (id: string) => `/api/offline/pages/${id}`;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: "chapterId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB no abrió"));
    req.onblocked = () => reject(new Error("IndexedDB bloqueada"));
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB falló"));
    });
  } finally {
    db.close();
  }
}

export function listDownloads(): Promise<DownloadRecord[]> {
  return withStore("readonly", (s) => s.getAll() as IDBRequest<DownloadRecord[]>).then((rows) =>
    rows.sort((a, b) => b.updatedAt - a.updatedAt),
  );
}

export function getDownload(chapterId: string): Promise<DownloadRecord | undefined> {
  return withStore("readonly", (s) => s.get(chapterId) as IDBRequest<DownloadRecord | undefined>);
}

export function putDownload(record: DownloadRecord): Promise<unknown> {
  return withStore("readwrite", (s) => s.put({ ...record, updatedAt: Date.now() }));
}

/** Registro inicial de un Capítulo aún sin descargar, a partir del manifiesto. */
export function newDownload(
  slug: string,
  externalId: string,
  manifest: {
    series: { title: string };
    chapter: { id: string; number: number };
    pages: DownloadPage[];
  },
): DownloadRecord {
  return {
    chapterId: manifest.chapter.id,
    slug,
    externalId,
    seriesTitle: manifest.series.title,
    number: manifest.chapter.number,
    pages: manifest.pages.map((p) => ({ id: p.id, position: p.position })),
    state: "pendiente",
    done: 0,
    bytes: 0,
    origin: "manual",
    updatedAt: Date.now(),
  };
}

/**
 * Revalidación al abrir con red (offline-pwa.md §Revalidación): si el
 * manifiesto fresco trae Páginas que la copia local no tiene, el Capítulo pasa
 * a `desactualizado` y se ofrece volver a descargarlo. Hasta entonces se sirve
 * la copia local, nunca una clave del proxy que no está en Cache Storage.
 */
export async function reconcileDownload(
  record: DownloadRecord,
  pages: DownloadPage[],
): Promise<DownloadRecord> {
  if (record.state !== "listo") return record;
  const have = new Set(record.pages.map((p) => p.id));
  const same = pages.length === record.pages.length && pages.every((p) => have.has(p.id));
  if (same) return record;
  const stale: DownloadRecord = { ...record, state: "desactualizado" };
  await putDownload(stale);
  return stale;
}

/** Cambios de estado durante la descarga; el llamador los pinta. */
export type Progress = (record: DownloadRecord) => void;

const PARALLEL = 4;

/**
 * Un Capítulo a la vez (offline-pwa.md §UI y cola). El lector y el menú de la
 * Serie pueden pedir Descargas distintas: sin esta cadena correrían juntas y
 * sumarían 8 peticiones al proxy.
 *
 * ponytail: cadena de promesas en memoria, no cola persistida reanudable; una
 * Descarga interrumpida por cerrar la app se retoma a mano (las Páginas ya
 * guardadas se saltan).
 */
let queue: Promise<unknown> = Promise.resolve();

/**
 * Descarga las Páginas que falten, 4 en paralelo. Cada respuesta se guarda con
 * su tamaño real medido del cuerpo: Next sirve el proxy con chunked y sin
 * Content-Length (medido en tests/offline-pages.spec.ts).
 */
export function downloadChapter(
  record: DownloadRecord,
  onProgress: Progress = () => {},
): Promise<DownloadRecord> {
  const run = queue.then(() => downloadNow(record, onProgress));
  // Un fallo no debe bloquear la siguiente Descarga de la cola.
  queue = run.catch(() => {});
  return run;
}

async function downloadNow(
  record: DownloadRecord,
  onProgress: Progress,
): Promise<DownloadRecord> {
  const cache = await caches.open(PAGES_CACHE);
  // Volver a descargar un Capítulo `desactualizado`: las Páginas que ya no
  // están en el manifiesto fresco se borran de Cache Storage, o quedarían
  // huérfanas para siempre (deleteDownload solo recorre record.pages).
  const previous = await getDownload(record.chapterId);
  if (previous) {
    const keep = new Set(record.pages.map((p) => p.id));
    await Promise.all(
      previous.pages.filter((p) => !keep.has(p.id)).map((p) => cache.delete(pageKey(p.id))),
    );
  }
  let current: DownloadRecord = { ...record, state: "descargando", bytes: 0 };
  await putDownload(current);
  onProgress(current);
  const pending = [] as DownloadPage[];
  for (const page of record.pages) {
    const hit = await cache.match(pageKey(page.id));
    if (hit) {
      // Las Páginas ya guardadas suman su tamaño real: sin esto, volver a
      // descargar dejaba el uso total por debajo de lo que ocupa el Capítulo.
      // Content-Length primero: leer el cuerpo entero solo para medirlo gasta
      // tanta RAM como la descarga misma.
      const len = Number(hit.headers.get("Content-Length"));
      current = {
        ...current,
        bytes: current.bytes + (Number.isFinite(len) && len > 0 ? len : (await hit.blob()).size),
      };
      continue;
    }
    pending.push(page);
  }
  current = { ...current, done: record.pages.length - pending.length };
  let failed = false;
  let cursor = 0;
  const worker = async () => {
    while (!failed && cursor < pending.length) {
      const page = pending[cursor++];
      try {
        const res = await fetch(pageKey(page.id));
        if (!res.ok) throw new Error(String(res.status));
        // El cuerpo entero da el tamaño real; el proxy no reenvía Content-Length.
        const blob = await res.blob();
        await cache.put(
          pageKey(page.id),
          new Response(blob, {
            headers: {
              "Content-Type": blob.type || "image/*",
              // Se persiste el tamaño medido: al volver a descargar, las Páginas
              // ya guardadas se cuentan sin releer su cuerpo entero en RAM.
              "Content-Length": String(blob.size),
            },
          }),
        );
        current = { ...current, done: current.done + 1, bytes: current.bytes + blob.size };
        await putDownload(current);
        onProgress(current);
      } catch {
        failed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, pending.length) }, worker));
  current = { ...current, state: failed ? "error" : "listo" };
  await putDownload(current);
  onProgress(current);
  return current;
}

/** Borra una Descarga: sus Páginas de Cache Storage y su manifiesto. */
export async function deleteDownload(chapterId: string): Promise<void> {
  const record = await getDownload(chapterId);
  if (record) {
    const cache = await caches.open(PAGES_CACHE);
    await Promise.all(record.pages.map((p) => cache.delete(pageKey(p.id))));
  }
  await withStore("readwrite", (s) => s.delete(chapterId));
}

/** Cierre de sesión explícito (offline-pwa.md): se purgan todas las Descargas. */
export async function purgeDownloads(): Promise<void> {
  const rows = await listDownloads().catch(() => [] as DownloadRecord[]);
  await Promise.all(rows.map((r) => deleteDownload(r.chapterId)));
  await caches.delete(PAGES_CACHE).catch(() => {});
}

/** «1,4 MB»: unidades decimales, como el uso que muestra el sistema. */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${value.toLocaleString("es", { maximumFractionDigits: 1 })} ${units[unit]}`;
}
