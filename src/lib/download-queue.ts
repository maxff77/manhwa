"use client";

import { useSyncExternalStore } from "react";

import {
  deleteDownload,
  downloadChapter,
  type FailureReason,
  failureReason,
  getDownload,
  isReadable,
  listDownloads,
  markFailed,
  newDownload,
  purgeEpoch,
  refreshReadMarks,
  stopDownload,
  stopSeries,
} from "@/lib/downloads";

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
  /** Para dejarlo en Error si ya no existe. Las entradas antiguas no los traen. */
  title?: string;
  number?: number;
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
  title: string,
  chapters: Array<{ id: string; externalId: string; number: number }>,
) {
  const base = Date.now();
  const epoch = purgeEpoch();
  for (const [index, c] of chapters.entries()) {
    // Una purga a mitad del bucle: no se vuelve a escribir lo que acaba de borrar.
    if (epoch !== purgeEpoch()) return;
    const entry: Entry = { chapterId: c.id, slug, externalId: c.externalId, order: base + index, title, number: c.number };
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

/** Cierre de sesión explícito (offline-pwa.md): la cola se descarta. */
export async function purgeDownloadQueue() {
  pending.splice(0).forEach((item) => item.settle());
  if (current) current.cancelled = true;
  failed = 0;
  reasons.clear();
  publish();
  await withStore("readwrite", (s) => s.clear()).catch(() => {
    // ponytail: best-effort, igual que la purga de Descargas y de Progreso.
  });
}

export const failedMessage = (count: number) =>
  count === 1
    ? "1 Capítulo no se pudo descargar. Inténtalo de nuevo."
    : `${count} Capítulos no se pudieron descargar. Inténtalo de nuevo.`;

interface Item extends Omit<Entry, "order"> {
  /** Retomada de una apertura anterior: sin red se queda guardada en vez de fallar. */
  restored: boolean;
  /** Reintentar y retomar respetan el origen; pedirla por Selección la hace manual. */
  keepOrigin: boolean;
  epoch: number;
  cancelled: boolean;
  /** Ya se están bajando sus Páginas: Cancelar la deja terminar. */
  started: boolean;
  /** Borrar o cancelar este Capítulo: corta también la petición de su lista. */
  abort: AbortController;
  saved: Promise<unknown>;
  settle: () => void;
}

/** Lo que la Cola tiene entre manos; null si no queda nada. */
export interface QueueState {
  done: number;
  total: number;
  chapterIds: ReadonlySet<string>;
  slugs: ReadonlySet<string>;
  /** Lo pedido que aún no ha terminado, para darle fila en Descargas. */
  items: ReadonlyArray<Pick<Item, "chapterId" | "slug" | "externalId" | "title" | "number">>;
}

let pending: Item[] = [];
let current: Item | null = null;
let done = 0;
let total = 0;
let failed = 0;
/** Causas de los fallos de esta tanda, para decir por qué si es una sola. */
const reasons = new Set<FailureReason | undefined>();
let draining = false;
let state: QueueState | null = null;
const listeners = new Set<() => void>();

/** Los avisos los pinta la app, que está montada en todas las pantallas. */
let notify = { failed: (_count: number, _reason?: FailureReason) => {}, quota: () => {} };
export function setQueueNotifier(next: typeof notify) {
  notify = next;
}

const live = () => (current && !current.cancelled ? [current, ...pending] : pending);

function publish() {
  const items = live();
  if (items.length === 0) {
    done = 0;
    total = 0;
    state = null;
  } else {
    state = {
      done,
      total,
      chapterIds: new Set(items.map((i) => i.chapterId)),
      slugs: new Set(items.map((i) => i.slug)),
      items,
    };
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useDownloadQueue(): QueueState | null {
  return useSyncExternalStore(subscribe, () => state, () => null);
}

type NewItem = Pick<Item, "chapterId" | "slug" | "externalId" | "title" | "number" | "restored" | "keepOrigin" | "saved">;

/** Se resuelve cuando cada Capítulo termina o se cancela. */
function push(items: NewItem[]): Promise<unknown> {
  const settled = items.map(
    (item) =>
      new Promise<void>((settle) => {
        pending.push({ ...item, epoch: purgeEpoch(), cancelled: false, started: false, abort: new AbortController(), settle });
      }),
  );
  total += items.length;
  publish();
  void drain();
  return Promise.all(settled);
}

const isQueued = (chapterId: string) => live().some((i) => i.chapterId === chapterId);

/** Añade Capítulos a la Cola y la anota en el dispositivo (#56). */
export function addDownloads(
  slug: string,
  title: string,
  chapters: Array<{ id: string; externalId: string; number: number }>,
  { retry = false }: { retry?: boolean } = {},
): Promise<unknown> {
  const fresh = chapters.filter((c) => !isQueued(c.id));
  const saved = enqueueDownloads(slug, title, fresh);
  // Lo descargado se lee sin red: sus Leídos se anotan ahora (#108).
  void refreshReadMarks([slug]);
  return push(
    fresh.map((c) => ({
      chapterId: c.id,
      slug,
      externalId: c.externalId,
      title,
      number: c.number,
      restored: false,
      keepOrigin: retry,
      saved,
    })),
  );
}

/** Quita lo que no ha empezado; el Capítulo en curso termina. */
export function cancelDownloads() {
  const dropped = pending.splice(0);
  if (current) {
    current.cancelled = true;
    if (!current.started) dropped.push(current);
  }
  for (const item of dropped) {
    void item.saved.then(() => dequeueDownloads([item.chapterId]));
    item.settle();
  }
  publish();
}

/** Saca de la Cola lo que coincida, corta sus peticiones y lo olvida de la Cola guardada. */
async function unqueue(match: (item: Item) => boolean) {
  const hit = (current ? [current, ...pending] : pending).filter(match);
  total -= live().filter(match).length;
  pending = pending.filter((i) => !match(i));
  for (const item of hit) {
    item.cancelled = true;
    item.abort.abort();
    // El que está en curso lo resuelve `drain` al soltarlo.
    if (item !== current) item.settle();
  }
  publish();
  await Promise.all(
    hit.map(async (item) => {
      await Promise.all([stopDownload(item.chapterId), item.saved]);
      await dequeueDownloads([item.chapterId]);
    }),
  );
}

/** Deja de descargar un Capítulo sin borrar lo que ya hay en el dispositivo (#111). */
export async function cancelDownload(chapterId: string): Promise<void> {
  await unqueue((i) => i.chapterId === chapterId);
  // También lo que no pasa por la Cola (Precarga).
  await stopDownload(chapterId);
  await dequeueDownloads([chapterId]);
}

/**
 * Borra o cancela un Capítulo concreto (#110): primero se cortan sus peticiones y
 * sale de la Cola, después se borra, y nada vuelve a escribirlo.
 */
export async function removeDownload(chapterId: string): Promise<void> {
  await cancelDownload(chapterId);
  await deleteDownload(chapterId);
}

/**
 * «Cancelar» de algo a medias: corta y borra lo incompleto. Si la copia terminó
 * mientras tanto se queda: una completa no se borra sin confirmar.
 */
export async function discardDownload(chapterId: string): Promise<void> {
  await cancelDownload(chapterId);
  if (!isReadable(await getDownload(chapterId))) await deleteDownload(chapterId);
}

/**
 * Borrar todo de una Serie (#110): lo pendiente sale de la Cola antes de borrar, o la
 * volvería a llenar. Devuelve false si algo no se pudo borrar.
 */
export async function removeSeries(slug: string): Promise<boolean> {
  stopSeries(slug);
  await unqueue((i) => i.slug === slug);
  // Se relee: la lista pudo crecer con la confirmación abierta.
  const rows = (await listDownloads()).filter((r) => r.slug === slug);
  let all = true;
  // Uno a uno: lo que falla se queda en la lista en vez de aparentar que se borró.
  for (const row of rows) {
    await removeDownload(row.chapterId).catch(() => {
      all = false;
    });
  }
  return all;
}

async function drain() {
  if (draining) return;
  draining = true;
  while (pending.length > 0) {
    const item = pending.shift()!;
    current = item;
    publish();
    await downloadItem(item);
    current = null;
    if (!item.cancelled) done++;
    item.settle();
    publish();
  }
  draining = false;
  if (failed > 0) notify.failed(failed, reasons.size === 1 ? [...reasons][0] : undefined);
  failed = 0;
  reasons.clear();
}

async function downloadItem(item: Item) {
  const { slug, externalId, chapterId, number, title } = item;
  const purged = () => item.epoch !== purgeEpoch();
  await item.saved;
  if (item.cancelled || purged()) return;
  const res = await fetch(`/api/series/${slug}/chapters/${encodeURIComponent(externalId)}/pages`, {
    signal: item.abort.signal,
  }).catch(() => null);
  // Antes que nada: una petición cortada a propósito no es un fallo de red.
  if (item.cancelled || purged()) return;
  // Sin red, 5xx, 408 y 429 son transitorios (igual que la cola de Progreso): lo
  // retomado se conserva para el próximo arranque en vez de perderse en silencio.
  if (item.restored && (!res || res.status >= 500 || res.status === 408 || res.status === 429)) {
    const later = pending.filter((i) => i.restored);
    pending = pending.filter((i) => !i.restored);
    later.forEach((i) => i.settle());
    item.cancelled = true;
    total -= later.length + 1;
    return;
  }
  try {
    // Un 4xx no se arregla reintentando: queda en Error y sale de la cola.
    if (!res?.ok) throw new Error(String(res?.status));
    const manifest = await res.json();
    const previous = item.keepOrigin
      ? await getDownload(manifest.chapter.id).catch(() => undefined)
      : undefined;
    if (item.cancelled || purged()) return;
    item.started = true;
    const result = await downloadChapter({
      ...newDownload(slug, externalId, manifest),
      origin: previous?.origin ?? "manual",
    });
    // La cuota llena tiene su propio aviso: no cuenta otra vez en el final.
    if (result.state === "error" || result.reason) {
      if (result.reason === "cuota") notify.quota();
      else {
        failed++;
        reasons.add(result.reason);
      }
    }
  } catch (error) {
    if (purged() || item.abort.signal.aborted) return;
    const reason =
      error instanceof DOMException && error.name === "QuotaExceededError"
        ? "cuota"
        : !res?.ok
          ? failureReason(res?.status)
          : undefined;
    failed++;
    reasons.add(reason);
    if (number !== undefined && title !== undefined) {
      await markFailed(slug, externalId, { id: chapterId, number }, title, reason);
    }
  }
  // Terminado (listo o en Error) sale de la cola guardada, salvo que se haya vuelto a pedir.
  if (!pending.some((i) => i.chapterId === chapterId)) await dequeueDownloads([chapterId]);
}

let resuming = false;

/** Al abrir la app: la cola guardada continúa sola y avisa con `onResume`. */
export async function resumeDownloadQueue(onResume: (count: number) => void) {
  if (resuming) return;
  resuming = true;
  try {
    const epoch = purgeEpoch();
    const entries = (await listDownloadQueue()).filter((e) => !isQueued(e.chapterId));
    if (entries.length === 0 || epoch !== purgeEpoch()) return;
    onResume(entries.length);
    void push(entries.map((e) => ({ ...e, restored: true, keepOrigin: true, saved: Promise.resolve() })));
  } finally {
    resuming = false;
  }
}
