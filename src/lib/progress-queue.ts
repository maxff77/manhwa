"use client";

import { purgeDownloadQueue } from "@/lib/download-queue";
import { purgeDownloads } from "@/lib/downloads";

/**
 * Cola de Progreso sin conexión (#36, offline-pwa.md §Progreso sin conexión).
 * Una entrada por Serie en IndexedDB: la última posición leída. El servidor
 * aplica última escritura gana al recibirla (upsert), sin historial.
 *
 * ponytail: se vacía con la app abierta (online, visibilitychange, arranque);
 * sin Background Sync, que no existe en iOS ni Firefox.
 */

const DB_NAME = "manhwa-progress-queue";
const STORE = "queue";
/** `expiresAt` de la sesión: distingue una sesión revocada de una caducada. */
const EXPIRES_KEY = "manhwa-session-expires";

/** Id del Usuario dueño de la sesión: una entrada no viaja con otra cuenta. */
const USER_KEY = "manhwa-session-user";

interface Entry {
  slug: string;
  chapterId: string;
  page: number;
  at: number;
  user?: string;
}

function currentUser(): string | undefined {
  try {
    return localStorage.getItem(USER_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: "slug" });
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

/** Anota la posición de una Serie; la nueva pisa a la anterior. */
export async function enqueueProgress(slug: string, chapterId: string, page: number) {
  try {
    await withStore("readwrite", (s) => s.put({ slug, chapterId, page, at: Date.now(), user: currentUser() } satisfies Entry));
  } catch {
    // Sin almacenamiento la posición local del lector sigue cubriendo este dispositivo.
  }
}

/** Capítulo del Progreso pendiente de enviar, por Serie (#112). */
export async function pendingProgress(): Promise<Record<string, string>> {
  try {
    const entries = await withStore("readonly", (s) => s.getAll() as IDBRequest<Entry[]>);
    return Object.fromEntries(entries.map((e) => [e.slug, e.chapterId]));
  } catch {
    return {};
  }
}

/**
 * Un PUT directo salió bien: la entrada vieja de la Serie ya no vale y un
 * vaciado posterior pisaría una posición más nueva (última escritura gana).
 */
export async function dropProgress(slug: string) {
  try {
    await withStore("readwrite", (s) => s.delete(slug));
  } catch {
    // Sin almacenamiento no hay cola que limpiar.
  }
}

/**
 * Guarda cuándo caduca la sesión actual y de quién es. Se llama en cada vaciado:
 * una sesión renovada o una cuenta nueva se notan. Devuelve `true` si el servidor
 * ya no la conoce y la fecha local sigue vigente: revocada, haya cola o no (#36).
 */
async function rememberSession() {
  try {
    const res = await fetch("/api/auth/get-session");
    if (!res.ok) return false;
    const body = (await res.json()) as {
      session?: { expiresAt?: string };
      user?: { id?: string };
    } | null;
    if (body === null) return Number(localStorage.getItem(EXPIRES_KEY)) > Date.now();
    const expires = body?.session?.expiresAt ? Date.parse(body.session.expiresAt) : NaN;
    if (Number.isFinite(expires)) localStorage.setItem(EXPIRES_KEY, String(expires));
    if (body?.user?.id) localStorage.setItem(USER_KEY, body.user.id);
  } catch {
    // Sin red: queda el valor anterior.
  }
  return false;
}

/** Cierre de sesión explícito: se descarta la cola y el rastro de la sesión. */
export async function purgeProgressQueue() {
  try {
    await withStore("readwrite", (s) => s.clear());
  } catch {
    // ponytail: best-effort, igual que la purga de Descargas.
  }
  try {
    localStorage.removeItem(EXPIRES_KEY);
    localStorage.removeItem(USER_KEY);
  } catch {
    // sin localStorage no hay nada que borrar
  }
}

/**
 * Borra del dispositivo todo lo que es de la cuenta: Descargas, Cola de descarga
 * y cola de Progreso. Best-effort: ningún fallo de almacenamiento detiene al resto.
 */
export async function purgeDevice() {
  await purgeDownloads().catch(() => {});
  await purgeDownloadQueue();
  await purgeProgressQueue();
}

/** Borra la entrada solo si nadie la reescribió mientras se enviaba. */
async function dropIfUnchanged(sent: Entry) {
  const db = await openDb();
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const get = store.get(sent.slug);
      get.onsuccess = () => {
        if ((get.result as Entry | undefined)?.at === sent.at) store.delete(sent.slug);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } finally {
    db.close();
  }
}

/**
 * 401 (offline-pwa.md): con la sesión local aún vigente por fecha la cuenta fue
 * revocada o borrada, así que se purgan Descargas y cola. Caducada por tiempo:
 * se conservan las Descargas. En ambos casos se pide login.
 */
async function sessionRejected() {
  const expires = Number(localStorage.getItem(EXPIRES_KEY));
  if (Number.isFinite(expires) && expires > Date.now()) {
    await purgeDevice();
  }
  // La cola se conserva para tras el login; en /entrar no se redirige otra vez
  // (cada carga la vuelve a vaciar y recibiría otro 401: bucle de navegaciones).
  if (!location.pathname.startsWith("/entrar")) {
    location.assign(`/entrar?next=${encodeURIComponent(location.pathname)}`);
  }
}

let flushing = false;

/** Envía la cola; se detiene al primer fallo de red o de servidor. */
export async function flushProgress() {
  if (flushing) return;
  flushing = true;
  try {
    if (await rememberSession()) return await sessionRejected();
    const user = currentUser();
    const entries = await withStore("readonly", (s) => s.getAll() as IDBRequest<Entry[]>);
    for (const entry of entries.sort((a, b) => a.at - b.at)) {
      // Otra cuenta inició sesión en este dispositivo: su Progreso no es de esta.
      if (entry.user && user && entry.user !== user) {
        await dropIfUnchanged(entry);
        continue;
      }
      let res: Response;
      try {
        res = await fetch(`/api/series/${entry.slug}/progress`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chapterId: entry.chapterId, page: entry.page }),
        });
      } catch {
        return;
      }
      if (res.status === 401) return await sessionRejected();
      // 5xx, 408 y 429 son transitorios: la entrada se conserva para el próximo vaciado.
      if (res.status >= 500 || res.status === 408 || res.status === 429) return;
      // 204 o un 4xx que reintentar no arregla (Serie o Capítulo ya no existen).
      await dropIfUnchanged(entry);
    }
  } catch {
    // IndexedDB no disponible: nada que vaciar.
  } finally {
    flushing = false;
  }
}
