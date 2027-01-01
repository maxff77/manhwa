"use client";

import { useSyncExternalStore } from "react";

import { coverUrl } from "@/lib/image-url";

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

export type FailureReason = "red" | "fuente" | "cuota";
export const REASON_LABEL: Record<FailureReason, string> = {
  red: "Falló la red",
  fuente: "Falló la Fuente",
  cuota: "Sin espacio",
};
const STATE_LABEL: Record<Exclude<DownloadState, "listo">, string> = {
  pendiente: "Pendiente",
  descargando: "Descargando",
  desactualizado: "Desactualizado",
  error: "Error",
};

/**
 * El estado en palabras, igual en Descargas y en la Serie; null si no hay nada que
 * señalar. `live`: está en la Cola o bajando. `compact`: en la casilla solo cabe la cuenta.
 */
export function stateText(record: DownloadRecord, live: boolean, compact = false): string | null {
  const count = (verb: string, done: number, total: number) => `${compact ? "" : `${verb} `}${done}/${total}`;
  if (live && record.incoming) return count("Actualizando", record.incoming.done, record.incoming.pages.length);
  if (record.state === "listo") return record.reason ? "Sin actualizar" : null;
  if (record.state !== "descargando") return STATE_LABEL[record.state];
  return live ? count("Descargando", record.done, record.pages.length) : "Interrumpido";
}

/** Causa según la respuesta; sin ella es la red. Lo demás (p. ej. sesión) queda sin causa. */
export const failureReason = (status?: number): FailureReason | undefined =>
  status === undefined || status === 408 || status === 504
    ? "red"
    : status === 404 || status === 502
      ? "fuente"
      : undefined;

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
  /** Por qué falló la última vez (#111). Los registros antiguos no la traen. */
  reason?: FailureReason;
  /** Lo que se está bajando para sustituir una copia legible, que no se toca hasta tenerlo entero (#111). */
  incoming?: { pages: DownloadPage[]; done: number };
  /** La descarga siguió sobre Páginas que ya estaban guardadas: cancelarla las borra (#111). */
  resumed?: boolean;
  updatedAt: number;
}

/** Hay una copia entera en el dispositivo que se puede leer. */
export const isReadable = (record?: DownloadRecord) =>
  record?.state === "listo" || record?.state === "desactualizado";

const DB_NAME = "manhwa-downloads";
const STORE = "chapters";
export const PAGES_CACHE = "offline-pages";
/** Clave estable por Página: un cambio futuro del modo de servido no invalida lo descargado. */
export const pageKey = (id: string) => `/api/offline/pages/${id}`;
/** Portadas de las Series descargadas (#112), aparte de las Páginas. */
export const COVERS_CACHE = "offline-covers";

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

export async function putDownload(record: DownloadRecord): Promise<void> {
  await withStore("readwrite", (s) => s.put({ ...record, updatedAt: Date.now() }));
  changed();
}

/**
 * Fuente única del estado de Descargas para la interfaz (#107): toda escritura
 * pasa por `putDownload` o `deleteDownload`, que avisan a quien esté leyendo.
 * ponytail: solo esta pestaña; otra necesitaría BroadcastChannel.
 */
let snapshot: DownloadRecord[] | null = null;
const listeners = new Set<() => void>();
let reads = 0;
/** La primera lectura falló: no es lo mismo que no tener Descargas (#108). */
let unreadable = false;

async function refresh() {
  const read = ++reads;
  const rows = await listDownloads().catch(() => null);
  // Una lectura más nueva manda sobre esta.
  if (read !== reads) return;
  snapshot = rows ?? snapshot;
  unreadable = snapshot === null;
  for (const listener of listeners) listener();
}

function changed() {
  if (snapshot !== null || listeners.size > 0) void refresh();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  void refresh();
  return () => void listeners.delete(listener);
}

/** Las Descargas del dispositivo, al día; null hasta la primera lectura. */
export function useDownloads(): DownloadRecord[] | null {
  return useSyncExternalStore(subscribe, () => snapshot, () => null);
}

export function useDownloadsFailed(): boolean {
  return useSyncExternalStore(subscribe, () => unreadable, () => false);
}

/**
 * Guarda la portada de una Serie descargada, si aún no está (#112). Best-effort:
 * sin portada la pantalla pinta un sustituto y se reintenta al abrir con red.
 */
export async function saveCover(slug: string): Promise<void> {
  const epoch = purges;
  const { signal } = coverRequests;
  try {
    const cache = await caches.open(COVERS_CACHE);
    const key = coverUrl(slug);
    if (await cache.match(key)) return;
    const res = await fetch(key, { signal });
    if (!res.ok) return;
    const blob = await res.blob();
    if (epoch !== purges) return;
    await cache.put(key, new Response(blob, { headers: { "Content-Type": blob.type || "image/*" } }));
    // Una purga o el borrado de la última Descarga mientras se guardaba: no se queda.
    if (epoch !== purges || !(await listDownloads()).some((r) => r.slug === slug)) {
      await cache.delete(key);
      return;
    }
    changed();
  } catch {
    // ponytail: sin red o sin almacenamiento no hay portada todavía.
  }
}

/** Un objeto por Serie en localStorage; sin almacenamiento cuenta como vacío. */
function bySlug<T>(key: string) {
  const all = (): Record<string, T> => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, T>;
    } catch {
      return {};
    }
  };
  const set = (slug: string, value: T): void => {
    try {
      localStorage.setItem(key, JSON.stringify({ ...all(), [slug]: value }));
    } catch {
      // ponytail: best-effort; sin almacenamiento no se sabe sin conexión.
    }
  };
  return { all, set };
}

/**
 * Capítulos Leídos por Serie según la última vez con red (#108), para
 * distinguirlos sin conexión. La marca vive en la cuenta; esto es una copia.
 */
const READ_KEY = "manhwa-read";
export const { all: getReadMarks, set: setReadMarks } = bySlug<string[]>(READ_KEY);

export function addReadMark(slug: string, externalId: string): void {
  setReadMarks(slug, [...new Set([...(getReadMarks()[slug] ?? []), externalId])]);
}

/** Número del Capítulo del Progreso por Serie, según la última vez con red (#112). */
const PROGRESS_KEY = "manhwa-progress-seen";
export const { all: getProgressMarks, set: setProgressMark } = bySlug<number>(PROGRESS_KEY);

/** Trae los Leídos y el Progreso de esas Series. Sin red no toca nada: la copia del SW sería más vieja. */
export async function refreshReadMarks(slugs: Iterable<string>): Promise<void> {
  if (!navigator.onLine) return;
  const epoch = purges;
  for (const slug of new Set(slugs)) {
    const res = await fetch(`/api/series/${slug}/progress`).catch(() => null);
    if (!res?.ok) continue;
    const body = (await res.json().catch(() => null)) as { read?: string[] } | null;
    if (epoch !== purges) return;
    if (body?.read) setReadMarks(slug, body.read);
    const number = res.headers.get("Progress-Number");
    if (number !== null) setProgressMark(slug, Number(number));
  }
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
 * Un fallo deja el Capítulo en Error, con Reintentar (#55). Una copia ya descargada
 * no se toca y, si no se puede leer lo guardado, no se escribe nada.
 */
export async function markFailed(
  slug: string,
  externalId: string,
  chapter: { id: string; number: number },
  title: string,
  reason?: FailureReason,
): Promise<DownloadRecord | undefined> {
  const stopped = stopGuard(slug, chapter.id);
  try {
    const previous = await getDownload(chapter.id);
    if (stopped() || previous?.state === "listo") return;
    // Una copia desactualizada solo anota por qué no se pudo actualizar.
    const record: DownloadRecord =
      previous?.state === "desactualizado"
        ? { ...previous, reason }
        : {
            ...(previous ?? newDownload(slug, externalId, { series: { title }, chapter, pages: [] })),
            state: "error",
            reason,
          };
    await putDownload(record);
    return record;
  } catch {
    // ponytail: sin almacenamiento solo queda el aviso.
    return;
  }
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

/** Sube con cada purga: lo pedido antes de ella deja de escribir en el dispositivo. */
let purges = 0;
export const purgeEpoch = () => purges;
/** La purga corta también las portadas que se estén pidiendo (#112). */
let coverRequests = new AbortController();
/** Sube al borrar o cancelar un Capítulo: lo pedido antes deja de escribirlo (#110). */
const stops = new Map<string, number>();
/** Sube al borrar todo de una Serie: alcanza también a lo que aún no tiene registro. */
const seriesStops = new Map<string, number>();
export function stopSeries(slug: string): void {
  seriesStops.set(slug, (seriesStops.get(slug) ?? 0) + 1);
}
/** La Descarga de Páginas en marcha; la cadena solo deja una a la vez. */
let active: { chapterId: string; abort: AbortController; done: Promise<unknown> } | null = null;

/** Se toma antes de la primera espera: dice si desde entonces hubo purga o borrado. */
function stopGuard(slug: string, chapterId: string): () => boolean {
  const epoch = purges;
  const stop = stops.get(chapterId);
  const series = seriesStops.get(slug);
  return () => epoch !== purges || stop !== stops.get(chapterId) || series !== seriesStops.get(slug);
}

/** Como `stopGuard`, para quien aún no sabe qué Capítulo va a pedir (la Precarga). */
function deletionGuard(): (slug: string, chapterId: string) => boolean {
  const chapters = new Map(stops);
  const series = new Map(seriesStops);
  return (slug, chapterId) =>
    chapters.get(chapterId) !== stops.get(chapterId) || series.get(slug) !== seriesStops.get(slug);
}

/** Si sus Páginas se están bajando ahora mismo en esta pestaña. */
export const isDownloading = (chapterId: string) => active?.chapterId === chapterId;

/**
 * Corta las peticiones de un Capítulo y espera a que deje de escribir. Lo que de
 * él estuviera esperando turno ya no empieza.
 */
export async function stopDownload(chapterId: string): Promise<void> {
  stops.set(chapterId, (stops.get(chapterId) ?? 0) + 1);
  const running = active;
  if (running?.chapterId !== chapterId) return;
  running.abort.abort();
  await running.done.catch(() => {});
}

/**
 * Descarga las Páginas que falten, 4 en paralelo. Cada respuesta se guarda con
 * su tamaño real medido del cuerpo: Next sirve el proxy con chunked y sin
 * Content-Length (medido en tests/offline-pages.spec.ts).
 */
export function downloadChapter(record: DownloadRecord): Promise<DownloadRecord> {
  const stopped = stopGuard(record.slug, record.chapterId);
  const run = queue.then(async () => {
    if (stopped()) return record;
    const abort = new AbortController();
    const done = downloadNow(record, stopped, abort.signal);
    active = { chapterId: record.chapterId, abort, done };
    try {
      return await done;
    } finally {
      active = null;
    }
  });
  // Un fallo no debe bloquear la siguiente Descarga de la cola.
  queue = run.catch(() => {});
  return run;
}

async function downloadNow(
  record: DownloadRecord,
  stopped: () => boolean,
  signal: AbortSignal,
): Promise<DownloadRecord> {
  const epoch = purges;
  // offline-pwa.md §Cuota: se pide almacenamiento persistente en la primera
  // Descarga manual. Best-effort: Chrome y Safari deciden solos, Firefox pregunta.
  if (record.origin === "manual") void navigator.storage?.persist?.().catch(() => {});
  const cache = await caches.open(PAGES_CACHE);
  const previous = await getDownload(record.chapterId);
  // Una copia legible se queda como está hasta tener entera la nueva (#111).
  const copy = previous && isReadable(previous) ? previous : null;
  const keep = new Set(record.pages.map((p) => p.id));
  const copied = new Set(copy?.pages.map((p) => p.id));
  const drop = (pages: DownloadPage[]) => Promise.all(pages.map((p) => cache.delete(pageKey(p.id))));
  // Las Páginas que ya no están en el manifiesto fresco se borran de Cache Storage, o
  // quedarían huérfanas para siempre.
  await drop(
    [...(previous?.incoming?.pages ?? []), ...(copy ? [] : (previous?.pages ?? []))].filter(
      (p) => !keep.has(p.id) && !copied.has(p.id),
    ),
  );
  let current: DownloadRecord = {
    ...record,
    state: "descargando",
    bytes: 0,
    resumed: !copy && (previous?.resumed || (previous?.done ?? 0) > 0),
  };
  const incoming = () => ({ pages: record.pages, done: current.done });
  const save = () => putDownload(copy ? { ...copy, reason: undefined, incoming: incoming() } : current);
  if (stopped()) return record;
  await save();
  void saveCover(record.slug);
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
  let reason: FailureReason | undefined;
  let cursor = 0;
  const worker = async () => {
    while (!failed && !stopped() && cursor < pending.length) {
      const page = pending[cursor++];
      try {
        const res = await fetch(pageKey(page.id), { signal });
        if (!res.ok) {
          failed = true;
          reason ??= failureReason(res.status);
          return;
        }
        // El cuerpo entero da el tamaño real; el proxy no reenvía Content-Length.
        const blob = await res.blob();
        if (stopped()) return;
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
        await save();
      } catch (error) {
        failed = true;
        // Cuota llena (#35): se distingue de un fallo de red para dar un rechazo claro.
        if (error instanceof DOMException && error.name === "QuotaExceededError") reason = "cuota";
        else if (error instanceof TypeError) reason ??= "red";
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, pending.length) }, worker));
  current = {
    ...current,
    state: failed ? "error" : "listo",
    reason,
  };
  if (stopped()) {
    // Cancelada: la copia vuelve a quedar sola. Con purga no se escribe nada.
    if (copy && epoch === purges) {
      await drop(record.pages.filter((p) => !copied.has(p.id)));
      await putDownload({ ...copy, incoming: undefined });
    }
    return record;
  }
  if (copy && failed) {
    const kept: DownloadRecord = { ...copy, reason: current.reason, incoming: incoming() };
    await putDownload(kept);
    return kept;
  }
  await putDownload(current);
  if (copy) await drop(copy.pages.filter((p) => !keep.has(p.id)));
  return current;
}

/** Borra una Descarga: sus Páginas de Cache Storage y su manifiesto. */
export async function deleteDownload(chapterId: string): Promise<void> {
  const record = await getDownload(chapterId);
  if (record) {
    const cache = await caches.open(PAGES_CACHE);
    const pages = [...record.pages, ...(record.incoming?.pages ?? [])];
    await Promise.all(pages.map((p) => cache.delete(pageKey(p.id))));
  }
  await withStore("readwrite", (s) => s.delete(chapterId));
  changed();
  // Con la última Descarga de la Serie se va su portada (#112).
  if (record && !(await listDownloads()).some((r) => r.slug === record.slug)) {
    const covers = await caches.open(COVERS_CACHE);
    await covers.delete(coverUrl(record.slug));
  }
}

/** Cierre de sesión explícito (offline-pwa.md): se purgan todas las Descargas. */
export async function purgeDownloads(): Promise<void> {
  purges++;
  active?.abort.abort();
  coverRequests.abort();
  coverRequests = new AbortController();
  // Espera a la Descarga en curso: una escritura ya lanzada cae antes del borrado.
  // ponytail: solo esta pestaña; otra pestaña descargando necesitaría BroadcastChannel.
  await queue;
  const rows = await listDownloads().catch(() => [] as DownloadRecord[]);
  await Promise.all(rows.map((r) => deleteDownload(r.chapterId)));
  await caches.delete(PAGES_CACHE).catch(() => {});
  await caches.delete(COVERS_CACHE).catch(() => {});
  // También lo pedido mientras se purgaba: su respuesta no puede volver a escribir las marcas.
  purges++;
  try {
    localStorage.removeItem(READ_KEY);
    localStorage.removeItem(PROGRESS_KEY);
  } catch {
    // sin localStorage no hay nada que borrar
  }
}

const PRELOAD_KEY = "manhwa-preload";

/**
 * Ajuste global de la Precarga automática (#35): apagado por defecto. Vive en el
 * dispositivo, igual que las Descargas.
 * ponytail: localStorage; sin almacenamiento (modo privado) cuenta como apagado.
 */
export function getPreloadEnabled(): boolean {
  try {
    return localStorage.getItem(PRELOAD_KEY) === "1";
  } catch {
    return false;
  }
}

export function setPreloadEnabled(on: boolean): void {
  try {
    localStorage.setItem(PRELOAD_KEY, on ? "1" : "0");
  } catch {
    // ponytail: best-effort; sin almacenamiento el ajuste no persiste.
  }
}

const PRELOAD_CAP_KEY = "manhwa-preload-cap";
/** Topes de bytes para automáticas (#35): 500 MB, 1 GB (por defecto) o 2 GB. */
export const PRELOAD_CAPS = [500_000_000, 1_000_000_000, 2_000_000_000] as const;
export const DEFAULT_PRELOAD_CAP = 1_000_000_000;

export function getPreloadCap(): number {
  try {
    const value = Number(localStorage.getItem(PRELOAD_CAP_KEY));
    // ponytail: el selector solo ofrece PRELOAD_CAPS; se acepta cualquier positivo
    // para que los tests puedan fijar un tope pequeño sin tocar la interfaz.
    return Number.isFinite(value) && value > 0 ? value : DEFAULT_PRELOAD_CAP;
  } catch {
    return DEFAULT_PRELOAD_CAP;
  }
}

export function setPreloadCap(bytes: number): void {
  try {
    localStorage.setItem(PRELOAD_CAP_KEY, String(bytes));
  } catch {
    // ponytail: best-effort; sin almacenamiento el tope no persiste.
  }
}

/**
 * Evicta automáticas no leídas, la más antigua primero, hasta que su total entra
 * en el tope (offline-pwa.md §Cuota). Una precarga nunca se ha leído por
 * construcción, así que la antigüedad es el orden. Las manuales nunca se tocan:
 * aquí ni se miran. `keepId` es el Capítulo recién precargado: no se evicta a sí
 * mismo, pero sus bytes cuentan para el tope.
 */
export async function evictAutomatic(cap: number, keepId?: string): Promise<void> {
  const autos = (await listDownloads())
    .filter((r) => r.origin === "auto" && r.chapterId !== keepId)
    .sort((a, b) => a.updatedAt - b.updatedAt);
  const kept = (await getDownload(keepId ?? ""))?.bytes ?? 0;
  let total = autos.reduce((sum, r) => sum + r.bytes, 0) + kept;
  for (const record of autos) {
    if (total <= cap) break;
    await deleteDownload(record.chapterId);
    total -= record.bytes;
  }
}

/**
 * Wi-Fi best-effort (#35): solo Chrome en Android expone `navigator.connection`.
 * Sin ese dato no se precarga, como pide el ticket.
 */
export function onWifi(): boolean {
  return connectionType() === "wifi";
}

/** Sin tipo de red la Precarga nunca se ejecuta, así que tampoco se ofrece (#113). */
export function canDetectWifi(): boolean {
  return connectionType() !== undefined;
}

function connectionType(): string | undefined {
  return (navigator as unknown as { connection?: { type?: string } }).connection?.type;
}

/**
 * Precarga automática (#35): con el ajuste encendido y Wi-Fi, descarga el próximo
 * Capítulo no Leído de cada Serie reciente. Se llama al abrir la app. Los
 * Capítulos que ya tienen Descarga se saltan, salvo una automática fallida o
 * desactualizada, que se reintenta.
 * ponytail: el tope se aplica tras cada Capítulo (el manifiesto no trae tamaños);
 * se evicta antes de la siguiente para no acumular más de un Capítulo de exceso.
 */
export async function preloadNext(): Promise<void> {
  if (!getPreloadEnabled() || !onWifi()) return;
  const epoch = purges;
  const deleted = deletionGuard();
  const res = await fetch("/api/preload/next").catch(() => null);
  if (!res?.ok) return;
  const { chapters } = (await res.json()) as {
    chapters: Array<{ slug: string; externalId: string }>;
  };
  for (const { slug, externalId } of chapters) {
    const pagesRes = await fetch(
      `/api/series/${slug}/chapters/${encodeURIComponent(externalId)}/pages`,
    ).catch(() => null);
    if (!pagesRes?.ok) continue;
    const manifest = await pagesRes.json();
    const existing = await getDownload(manifest.chapter.id);
    // Tras la última espera: downloadChapter toma el contador al llamarlo.
    if (epoch !== purges) return;
    // Lo borrado mientras se preguntaba no vuelve.
    if (deleted(slug, manifest.chapter.id)) continue;
    // Se salta lo que ya existe, salvo una automática que quedó a medias o vieja:
    // esa se reintenta (una manual nunca se toca sin petición del Usuario).
    if (existing && !(existing.origin === "auto" && existing.state !== "listo" && existing.state !== "descargando")) {
      continue;
    }
    await downloadChapter({ ...newDownload(slug, externalId, manifest), origin: "auto" }).catch(
      () => {},
    );
    await evictAutomatic(getPreloadCap(), manifest.chapter.id);
  }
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
