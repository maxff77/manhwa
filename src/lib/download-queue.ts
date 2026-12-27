"use client";

import { downloadChapter, getDownload, newDownload, purgeEpoch } from "@/lib/downloads";

/**
 * Cola de descarga persistente (#56, offline-pwa.md §UI y cola). Una entrada por
 * Capítulo pendiente en IndexedDB propia (no toca la de Descargas). Al reabrir la
 * app la cola continúa sola.
 *
 * ponytail: se retoma con la app abierta; sin Background Sync (no existe en iOS ni Firefox).
 */

const DB_NAME = "manhwa-download-queue";
const STORE = "queue";

interface Entry {
  chapterId: string;
  slug: string;
  externalId: string;
  /** Orden de lectura en que se pidió. */
  order: number;
}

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
      const req = run(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB falló"));
    });
  } finally {
    db.close();
  }
}

/** Anota los Capítulos pedidos. Best-effort: sin almacenamiento la cola sigue en memoria. */
export async function enqueueDownloads(
  slug: string,
  chapters: Array<{ id: string; externalId: string }>,
) {
  const base = Date.now();
  const epoch = purgeEpoch();
  for (const [index, c] of chapters.entries()) {
    // Una purga a mitad del bucle: no se vuelve a escribir lo que acaba de borrar.
    if (epoch !== purgeEpoch()) return;
    const entry: Entry = { chapterId: c.id, slug, externalId: c.externalId, order: base + index };
    await withStore("readwrite", (s) => s.put(entry)).catch(() => {});
  }
}

/** El Capítulo terminó (listo o con Error) o se canceló: sale de la cola guardada. */
export async function dequeueDownloads(chapterIds: string[]) {
  for (const id of chapterIds) {
    await withStore("readwrite", (s) => s.delete(id)).catch(() => {});
  }
}

export async function listDownloadQueue(): Promise<Entry[]> {
  const rows = await withStore("readonly", (s) => s.getAll() as IDBRequest<Entry[]>).catch(
    () => [] as Entry[],
  );
  return rows.sort((a, b) => a.order - b.order);
}

/** Cierre de sesión explícito (offline-pwa.md): la cola guardada se descarta. */
export async function purgeDownloadQueue() {
  await withStore("readwrite", (s) => s.clear()).catch(() => {
    // ponytail: best-effort, igual que la purga de Descargas y de Progreso.
  });
}

let resuming = false;

/**
 * Al abrir la app: continúa la cola guardada y avisa con `onResume`. Un fallo de
 * red conserva lo que falta; un Capítulo que ya no existe o que termina en Error
 * sale de la cola para no repetirse en cada apertura.
 */
export async function resumeDownloadQueue(onResume: (count: number) => void) {
  if (resuming) return;
  resuming = true;
  const epoch = purgeEpoch();
  try {
    const entries = await listDownloadQueue();
    if (entries.length === 0) return;
    onResume(entries.length);
    for (const entry of entries) {
      let res: Response;
      try {
        res = await fetch(
          `/api/series/${entry.slug}/chapters/${encodeURIComponent(entry.externalId)}/pages`,
        );
      } catch {
        return; // sin red: lo pendiente espera al próximo arranque
      }
      // 5xx, 408 y 429 son transitorios (igual que la cola de Progreso): la entrada
      // se conserva para el próximo arranque en vez de perderse en silencio.
      if (res.status >= 500 || res.status === 408 || res.status === 429) return;
      if (res.ok) {
        const manifest = await res.json();
        const previous = await getDownload(manifest.chapter.id).catch(() => undefined);
        if (epoch !== purgeEpoch()) return;
        await downloadChapter({
          ...newDownload(entry.slug, entry.externalId, manifest),
          origin: previous?.origin ?? "manual",
        }).catch(() => {
          // ponytail: el Error queda en el registro de Descargas, donde Reintentar lo recupera.
        });
      }
      // Un 4xx (Serie o Capítulo ya no existen) no se arregla reintentando: sale de la cola.
      await dequeueDownloads([entry.chapterId]);
    }
  } finally {
    resuming = false;
  }
}
