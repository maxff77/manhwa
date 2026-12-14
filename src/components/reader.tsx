"use client";

import { AlertDialog, Button, Drawer, Spinner, toast } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import NextLink from "next/link";
import { type ImgHTMLAttributes, useCallback, useEffect, useRef, useState } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  type DownloadRecord,
  deleteDownload,
  downloadChapter,
  getDownload,
  listDownloads,
  newDownload,
  PAGES_CACHE,
  pageKey,
  reconcileDownload,
} from "@/lib/downloads";
import { dropProgress, enqueueProgress } from "@/lib/progress-queue";
import { chapterNumber } from "@/lib/format";

interface ManifestPage {
  id: string;
  position: number;
  url: string;
}
interface ChapterRef {
  externalId: string;
  number: number;
}
interface Manifest {
  series: { id: string; slug: string; title: string };
  chapter: { id: string; number: number; title: string | null; publishedAt: string | null };
  pages: ManifestPage[];
  prevChapter: ChapterRef | null;
  nextChapter: ChapterRef | null;
  chapters: ChapterRef[];
}

const BACK = "m15 18-6-6 6-6";
const FORWARD = "m9 18 6-6-6-6";
const GRID = "M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z";
const HOME =
  "M3 10a2 2 0 0 1 .7-1.53l7-6a2 2 0 0 1 2.6 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 21v-8a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v8";
const DOWNLOAD = "M12 3v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2";

/**
 * Página del lector. Una Página descargada se pide a `/api/offline/pages/<id>`,
 * que solo el service worker puede servir desde Cache Storage. Donde no hay SW
 * (`next dev`, o la primera carga antes de que tome el control) esa ruta es el
 * proxy y falla sin red o con la Fuente caída: se lee la copia de Cache Storage
 * directo y se pinta como blob. Sin `src` hasta decidirlo, para no disparar la
 * petición al proxy que luego se descartaría.
 */
function PageImg({ src, ...rest }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  const [resolved, setResolved] = useState<{ from: string; url: string } | null>(null);
  const isLocal = src.startsWith("/api/offline/pages/");
  useEffect(() => {
    if (!isLocal || navigator.serviceWorker?.controller) {
      setResolved({ from: src, url: src });
      return;
    }
    let alive = true;
    let objectUrl: string | undefined;
    caches
      .open(PAGES_CACHE)
      .then((cache) => cache.match(src))
      .then((res) => res?.blob())
      .then((blob) => {
        if (!alive) return;
        objectUrl = blob ? URL.createObjectURL(blob) : undefined;
        setResolved({ from: src, url: objectUrl ?? src });
      })
      .catch(() => alive && setResolved({ from: src, url: src }));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src, isLocal]);
  // eslint-disable-next-line @next/next/no-img-element
  return <img {...rest} src={resolved?.from === src ? resolved.url : undefined} />;
}

function Icon({ d }: { d: string }) {
  return (
    <svg
      aria-hidden="true"
      className="size-5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.75"
      viewBox="0 0 24 24"
    >
      <path d={d} />
    </svg>
  );
}

/** Centra el Capítulo actual en la lista sin mover la ventana (scrollIntoView movería el lector). */
function centerInList(el: HTMLElement | null) {
  const box = el?.closest<HTMLElement>(".drawer__body");
  if (el && box) box.scrollTop = el.offsetTop - box.clientHeight / 2 + el.offsetHeight / 2;
}

/** Ventana B aprobada en el prototipo (#5): [actual-2, actual+5] con src. */
const AHEAD = 5;
const BEHIND = 2;
/** Olympus no expone dimensiones (v1.md): ratio por defecto hasta cargar. */
const DEFAULT_RATIO = 720 / 1800;

/**
 * Estado local del lector en IndexedDB (v1.md): dimensiones naturales por
 * Página y posición exacta de lectura por Capítulo. La posición vive aquí, no
 * en localStorage: el Progreso offline (#32) leerá esta misma base.
 */
function openReaderDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    const req = indexedDB.open("manhwa-reader", 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("dims")) db.createObjectStore("dims");
      if (!db.objectStoreNames.contains("pos")) db.createObjectStore("pos");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
}

/** Lectura de una clave; `undefined` si no hay base o no hay valor. */
function idbGet<T>(db: IDBDatabase | null, store: string, key: string): Promise<T | undefined> {
  return new Promise((resolve) => {
    if (!db) return resolve(undefined);
    try {
      const req = db.transaction(store).objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

function idbPut(db: IDBDatabase | null, store: string, key: string, value: unknown) {
  if (!db) return;
  try {
    db.transaction(store, "readwrite").objectStore(store).put(value, key);
  } catch {
    // Cuota o cierre de la base: el dato se pierde, la lectura sigue.
  }
}

async function readDims(db: IDBDatabase | null, ids: string[]) {
  const entries = await Promise.all(
    ids.map(async (id) => [id, await idbGet<number>(db, "dims", id)] as const),
  );
  return Object.fromEntries(entries.filter(([, ratio]) => typeof ratio === "number")) as Record<
    string,
    number
  >;
}

/** Cada error de imagen sale por beacon: log estructurado, sin tabla (image-pipeline.md). */
function beacon(pageId: string, chapterId: string, url: string) {
  try {
    navigator.sendBeacon(
      "/api/image-errors",
      new Blob([JSON.stringify({ pageId, chapterId, url })], { type: "application/json" }),
    );
  } catch {
    // sendBeacon puede fallar por tamaño; el placeholder ya cubre al lector.
  }
}

/**
 * El lector toma slug y externalId de la ruta real, no de props del servidor:
 * así el mismo shell prerenderizado (/~reader) sirve para cualquier Capítulo
 * cuando el service worker lo responde sin conexión (#32).
 *
 * `useParams` no sirve aquí: al responder /series/<slug>/capitulo/<id> con el
 * HTML de /~reader, Next conserva los params de la página precacheada (vacíos),
 * no los de la URL navegada (medido: el enlace «Volver a la Serie» salía a
 * `/series`). El pathname sí es el real.
 */
function useChapterParams() {
  const [params, setParams] = useState({ slug: "", externalId: "" });
  useEffect(() => {
    const match = /^\/series\/([^/]+)\/capitulo\/([^/]+)/.exec(window.location.pathname);
    if (!match) return;
    setParams({ slug: decodeURIComponent(match[1]), externalId: decodeURIComponent(match[2]) });
  }, []);
  return params;
}

export function Reader() {
  const { slug, externalId } = useChapterParams();
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [failed, setFailed] = useState(false);
  const [current, setCurrent] = useState(0);
  const [ratios, setRatios] = useState<Record<string, number>>({});
  /**
   * Por Página: `tries` 0 = original, 1 = cache-buster, 2+ = placeholder;
   * `bust` sube con cada «Reintentar» manual para que la URL cambie de verdad
   * (con el mismo `retry=1` el navegador no volvía a pedirla).
   */
  const [attempts, setAttempts] = useState<Record<string, { tries: number; bust: number }>>({});
  const figures = useRef<Array<HTMLElement | null>>([]);
  const readerDb = useRef<IDBDatabase | null>(null);
  /** Mientras se restaura la posición no se guarda nada: ver el efecto de scroll. */
  const restoring = useRef(true);
  /** Progreso del servidor para esta Serie (#29): Página guardada en cualquier dispositivo. */
  const serverPos = useRef<{ externalId: string; page: number } | null>(null);
  /** Hay sesión: sin ella el lector no escribe Progreso (v1.md) ni marca Leído (#42).
   * Es estado, no solo ref: el botón de Descarga (#34) se pinta con él y un ref
   * que cambia dentro de un efecto no vuelve a renderizar (medido: el botón
   * nunca aparecía con sesión iniciada). El ref sigue para los handlers. */
  const [loggedIn, setLoggedIn] = useState(false);
  const loggedInRef = useRef(false);
  /** Capítulos Leídos de la Serie (#42), por `externalId`: la lista los marca. */
  const [read, setRead] = useState<ReadonlySet<string>>(() => new Set());
  /** Copia para el efecto de guardado, que no se re-ejecuta al marcar. */
  const readRef = useRef(read);
  /** Barras visibles: se ocultan al bajar leyendo y vuelven al subir, al tocar o al llegar a un extremo. */
  const [chrome, setChrome] = useState(true);
  const [listOpen, setListOpen] = useState(false);
  const lastY = useRef(0);
  /** Descarga de este Capítulo (#34): null hasta que el manifiesto llega. */
  const [download, setDownload] = useState<DownloadRecord | null>(null);
  const [downloading, setDownloading] = useState(false);
  /** Una Descarga manual nunca se borra sin confirmación (offline-pwa.md). */
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** URL de origen por Página: al borrar la Descarga se vuelve al hotlink. */
  const sourceUrls = useRef<Record<string, string>>({});
  /** Manifiesto fresco de la API: volver a descargar un Capítulo
   * `desactualizado` parte de él. El que se pinta es la copia local, así que
   * usarlo dejaría fuera las Páginas nuevas para siempre. */
  const freshManifest = useRef<Manifest | null>(null);

  useEffect(() => {
    let alive = true;
    // Al cambiar de Capítulo el shell se reutiliza: se limpia el estado del
    // anterior para no mostrar sus Páginas ni su posición mientras carga.
    // El array de figuras también: si conserva los nodos desmontados del
    // Capítulo anterior, `offsetTop` vale 0 y la búsqueda binaria cree que
    // todas las Páginas están en la cima (la ventana nunca avanza).
    figures.current = [];
    setManifest(null);
    setFailed(false);
    setCurrent(0);
    setAttempts({});
    setChrome(true);
    setListOpen(false);
    setDownload(null);
    // El shell se reutiliza entre Capítulos: el manifiesto fresco y las URL de
    // origen del anterior no valen aquí. Sin limpiarlos, «volver a descargar» o
    // borrar la copia usarían Páginas de otro Capítulo.
    freshManifest.current = null;
    sourceUrls.current = {};
    window.scrollTo(0, 0);
    // El pathname se lee en un efecto: en el primer render los params aún
    // están vacíos y pedir /api/series//chapters//pages sería un 404 inútil.
    if (!slug || !externalId) return;
    // Un Capítulo descargado se lee cache-first incluso online (#34): el
    // manifiesto guardado en IndexedDB manda y sus Páginas salen de Cache
    // Storage por pageId. Sin copia local, el manifiesto viene de la API.
    /** Manifiesto reconstruido desde la copia local: vale sin red y cuando la
     * Fuente cambió las Páginas (offline-pwa.md: «hasta entonces se sirve la
     * copia local»). Solo lista Páginas que están en Cache Storage. */
    const fromLocal = (record: DownloadRecord, base?: Manifest): Manifest => ({
      series: base?.series ?? { id: "", slug, title: record.seriesTitle },
      chapter: base?.chapter ?? {
        id: record.chapterId,
        number: record.number,
        title: null,
        publishedAt: null,
      },
      pages: record.pages.map((p) => ({ ...p, url: pageKey(p.id) })),
      prevChapter: base?.prevChapter ?? null,
      nextChapter: base?.nextChapter ?? null,
      chapters: base?.chapters ?? [{ externalId, number: record.number }],
    });
    const loadManifest = async (): Promise<{
      data: Manifest;
      local: DownloadRecord | null;
      shown: Manifest;
    }> => {
      const res = await fetch(
        `/api/series/${slug}/chapters/${encodeURIComponent(externalId)}/pages`,
      ).catch(() => null);
      if (res?.ok) {
        const data = (await res.json()) as Manifest;
        freshManifest.current = data;
        const saved = await getDownload(data.chapter.id);
        // Con red se revalida el manifiesto (offline-pwa.md): si la Fuente
        // cambió las Páginas, la copia pasa a `desactualizado` y se sigue
        // sirviendo la local hasta que el Usuario vuelva a descargar.
        const local = saved ? await reconcileDownload(saved, data.pages) : null;
        if (!local || local.state === "pendiente" || local.state === "error") {
          return { data, local, shown: data };
        }
        // `listo` y `desactualizado` se leen de la copia local: apuntar los ids
        // frescos al proxy daría una clave que no está en Cache Storage.
        return { data, local, shown: fromLocal(local, data) };
      }
      // Sin red: se busca la Descarga por slug + externalId, que es lo que
      // trae la URL. Sin ella no hay nada que leer.
      const rows = await listDownloads().catch(() => [] as DownloadRecord[]);
      const local = rows.find(
        (r) =>
          r.slug === slug &&
          r.externalId === externalId &&
          (r.state === "listo" || r.state === "desactualizado"),
      );
      if (!local) throw new Error("sin manifiesto");
      const data = fromLocal(local);
      return { data, local, shown: data };
    };
    void loadManifest()
      .then(async ({ data, local, shown }) => {
        if (!alive) return;
        readerDb.current = await openReaderDb();
        const saved = await readDims(readerDb.current, shown.pages.map((p) => p.id));
        // Progreso del servidor (#29): 401 = visitante, no escribe ni restaura.
        // Un fallo de red no bloquea la lectura: se sigue con lo local.
        try {
          const res = await fetch(`/api/series/${slug}/progress`);
          if (res.ok) {
            loggedInRef.current = true;
            setLoggedIn(true);
            const body = (await res.json()) as {
              progress: { externalId: string; page: number } | null;
              read: string[];
            };
            serverPos.current = body.progress;
            readRef.current = new Set(body.read);
          }
        } catch {
          // Sin red: el offset local cubre este dispositivo.
        }
        if (!alive) return;
        // Las URL de origen se guardan antes de sustituirlas: al borrar la
        // Descarga el lector vuelve al hotlink sin volver a pedir el manifiesto.
        // Solo las del hotlink: sin red `data` ya viene del proxy y pisar el
        // mapa con esas claves dejaría al lector apuntando al proxy tras borrar.
        const hotlinks = data.pages.filter((p) => !p.url.startsWith("/api/offline/pages/"));
        if (hotlinks.length > 0) {
          sourceUrls.current = Object.fromEntries(hotlinks.map((p) => [p.id, p.url]));
        }
        // `shown` ya decide qué Páginas salen de Cache Storage (#34): con copia
        // `listo` o `desactualizado` son las locales; sin ella, el hotlink.
        setDownload(local ?? newDownload(slug, externalId, data));
        setRatios(saved);
        setRead(readRef.current);
        setManifest(shown);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [slug, externalId]);

  const pages = manifest?.pages ?? [];

  /** Página bajo el borde superior del viewport; búsqueda binaria sobre offsets. */
  const indexAt = useCallback(
    (y: number) => {
      let lo = 0;
      let hi = pages.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        const el = figures.current[mid];
        if (el && el.offsetTop <= y) lo = mid;
        else hi = mid - 1;
      }
      return lo;
    },
    [pages.length],
  );

  useEffect(() => {
    if (!manifest || pages.length === 0) return;
    const chapterId = manifest.chapter.id;
    let ticking = false;
    // Restauración por Página + offset dentro de ella (prototipo B). Hasta que
    // termina no se guarda nada: el scroll del arranque pisaría la posición
    // previa con la cima antes de haberla leído.
    restoring.current = true;
    // Umbral de lectura de esta visita: ver `sendProgress`.
    let startPage = 0;
    let pastStart = false;
    // Leído (#42): llegar al final por scroll del Usuario. Cuenta la última
    // Página bajo el borde superior (el «30/30») o ya entera a la vista: una
    // última Página corta nunca llega arriba. `atEnd` arranca con la posición
    // restaurada: el salto no cuenta, hay que llegar.
    const reachedEnd = (y: number) => {
      const last = figures.current[pages.length - 1];
      return !!last && (y >= last.offsetTop || y + window.innerHeight >= last.offsetTop + last.offsetHeight);
    };
    let atEnd = true;
    // ponytail: sin reintento si falla el PUT; la marca se corrige al recargar y la cola offline es #32.
    const markRead = () => {
      if (!loggedInRef.current || readRef.current.has(externalId)) return;
      readRef.current = new Set(readRef.current).add(externalId);
      setRead(readRef.current);
      void fetch(`/api/series/${slug}/chapters/${encodeURIComponent(externalId)}/read`, {
        method: "PUT",
        keepalive: true,
      }).catch(() => {});
    };
    // Progreso del servidor para este Capítulo (#29): la Página manda sobre
    // el offset local cuando el servidor dice otra Página (otro dispositivo).
    const remote = serverPos.current?.externalId === externalId ? serverPos.current : null;
    void idbGet<{ page: number; off: number }>(readerDb.current, "pos", chapterId).then((local) => {
      requestAnimationFrame(() => {
        // Mismo dispositivo: Página + offset exacto. Otro dispositivo (o sin
        // dato local): la Página del servidor, al inicio de ella.
        const target =
          local && (!remote || local.page === remote.page)
            ? local
            : remote
              ? { page: remote.page, off: 0 }
              : null;
        const fig = target ? figures.current[target.page] : null;
        if (fig) window.scrollTo(0, fig.offsetTop + (target!.off || 0));
        // El salto de la restauración no cuenta como «bajar leyendo».
        lastY.current = window.scrollY;
        atEnd = reachedEnd(window.scrollY);
        startPage = indexAt(window.scrollY);
        setCurrent(startPage);
        restoring.current = false;
      });
    });
    // ponytail: throttle por tiempo (5 s) con envío pendiente; cola offline es #32.
    let lastSent = 0;
    let pending: ReturnType<typeof setTimeout> | null = null;
    // La última Página que ESTE lector escribió. Arranca en la del servidor
    // para no reenviarla al salir y pisar la de otro dispositivo.
    let sentPage = remote?.page ?? -1;
    // El cleanup corre cuando Next ya desmontó las figuras: `indexAt` leería
    // `offsetTop` 0 y mandaría la Página 0 sobre la guardada. La posición viva
    // se anota en cada scroll y el flush usa esa, no el DOM.
    let live: { page: number; off: number } | null = null;
    const push = (page: number) => {
      if (!loggedInRef.current || page === sentPage) return;
      sentPage = page;
      lastSent = Date.now();
      serverPos.current = { externalId, page };
      void fetch(`/api/series/${slug}/progress`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chapterId, page }),
        keepalive: true,
      })
        .then((res) => {
          if (res.ok) return void dropProgress(slug);
          // 5xx o 401 online: la posición espera en la cola; el vaciado decide
          // (reintento en el 5xx, purga o login en el 401).
          if (res.status >= 500) sentPage = -1;
          if (res.status >= 500 || res.status === 401) void enqueueProgress(slug, chapterId, page);
        })
        .catch(() => {
          // Sin red: el offset local cubre este dispositivo y la posición
          // espera en la cola de Progreso (#36) hasta que vuelva la red.
          sentPage = -1;
          void enqueueProgress(slug, chapterId, page);
        });
    };
    const sendProgress = (page: number, now = false) => {
      if (!loggedInRef.current || page === sentPage) return;
      // Solo cuenta como lectura bajar de verdad (#40): hasta que la Página
      // viva supera la de inicio de esta visita (la primera o la restaurada)
      // no se escribe nada. Abrir, rozar, ocultar la pestaña o el salto de
      // restauración no la superan. Cruzado, todo sigue como antes.
      if (!pastStart) {
        if (page <= startPage) return;
        pastStart = true;
      }
      if (pending) clearTimeout(pending);
      const wait = now ? 0 : Math.max(0, 5_000 - (Date.now() - lastSent));
      if (wait === 0) push(page);
      // El envío pendiente manda la Página que se pidió, no la del DOM al
      // dispararse: al salir, Next ya restauró el scroll y `indexAt` daba otra.
      else pending = setTimeout(() => push(live?.page ?? page), wait);
    };
    // El scroll que dispara la navegación interna ya no describe la lectura:
    // Next restaura la posición de la ruta destino antes del cleanup (medido:
    // salir desde la Página 10 guardaba la 9 y luego la 0). Un clic en un
    // enlace cierra el lector; a partir de ahí solo manda la posición viva.
    let leaving = false;
    const onClickCapture = (event: MouseEvent) => {
      if ((event.target as Element | null)?.closest("a")) leaving = true;
    };
    // `y` viene del evento de scroll (síncrono); sin él se lee el DOM ahora.
    const save = (y = window.scrollY) => {
      if (restoring.current || leaving) return;
      const page = indexAt(y);
      const off = Math.max(0, y - (figures.current[page]?.offsetTop ?? 0));
      live = { page, off };
      idbPut(readerDb.current, "pos", chapterId, { page, off });
      sendProgress(page);
      const end = reachedEnd(y);
      if (end && !atEnd) markRead();
      atEnd = end;
    };
    const onScroll = () => {
      if (ticking || leaving) return;
      ticking = true;
      // La posición se lee en el propio evento, síncrono: en el frame del rAF
      // Next ya puede haber restaurado el scroll de la ruta destino.
      const y = window.scrollY;
      save(y);
      requestAnimationFrame(() => {
        ticking = false;
        if (leaving) return;
        const dy = y - lastY.current;
        lastY.current = y;
        const atEdge = y < 80 || y + window.innerHeight > document.documentElement.scrollHeight - 240;
        if (atEdge || dy < -6) setChrome(true);
        else if (dy > 6) setChrome(false);
        setCurrent(indexAt(y));
      });
    };
    // Al salir se envía ya la última posición viva, sin esperar el throttle ni
    // volver a leer el DOM: las figuras pueden estar desmontadas.
    const flush = () => {
      leaving = true;
      if (pending) clearTimeout(pending);
      pending = null;
      if (!restoring.current && live) sendProgress(live.page, true);
    };
    // Ocultar la pestaña envía ya, pero no cierra el lector: al volver se
    // sigue leyendo y guardando.
    const onHide = () => {
      if (document.visibilityState !== "hidden") return;
      save();
      if (!restoring.current && live) sendProgress(live.page, true);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("click", onClickCapture, true);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("click", onClickCapture, true);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [manifest, indexAt, slug, externalId]);

  if (failed) {
    const online = navigator.onLine;
    return (
      <div className="grid min-h-dvh place-items-center px-4">
        <div className="flex flex-col items-center gap-4 text-center">
          {/* `failed` solo se activa tras el efecto, ya en el cliente: navigator existe. */}
          <p role="alert" className="max-w-xs text-sm text-pretty text-muted">
            {online
              ? "No se pudo cargar el Capítulo. Recarga la página para intentarlo de nuevo."
              : "Sin conexión y este Capítulo no está descargado. Conéctate o abre tus Descargas para seguir leyendo."}
          </p>
          <div className="flex flex-col items-center gap-2">
            <NextLink href={`/series/${slug}`} className="text-sm font-medium underline underline-offset-4">
              Volver a la Serie
            </NextLink>
            {online ? null : (
              <NextLink href="/biblioteca#descargas" className="text-sm font-medium underline underline-offset-4">
                Abrir Descargas
              </NextLink>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!manifest) {
    return (
      <div className="grid min-h-dvh place-items-center" role="status" aria-label="Cargando Capítulo">
        <Spinner size="lg" />
      </div>
    );
  }

  const chapterHref = (ref: ChapterRef) => `/series/${slug}/capitulo/${ref.externalId}`;

  const startDownload = async () => {
    if (!download || downloading) return;
    setDownloading(true);
    try {
      // Volver a descargar un Capítulo `desactualizado` parte del manifiesto
      // fresco de la API, no del que se pinta (la copia local): si no, las
      // Páginas nuevas nunca se piden. Los bytes los recalcula downloadNow
      // desde Cache Storage; pasarle los viejos los contaría dos veces.
      const fresh = newDownload(slug, externalId, freshManifest.current ?? manifest);
      const done = await downloadChapter({ ...fresh, origin: download.origin }, setDownload);
      setDownload(done);
      // Cuota llena (#35): rechazo claro con botón a Descargas para liberar espacio.
      if (done.state === "error" && done.reason === "cuota") {
        toast.danger("No hay espacio en este dispositivo para guardar la Descarga", {
          timeout: 10000,
          actionProps: {
            children: "Descargas",
            variant: "secondary",
            onPress: () => {
              window.location.assign("/biblioteca#descargas");
            },
          },
          // testid del aviso para los tests de navegador.
          // ponytail: Toast no expone data-testid; el test busca por texto.
        });
      }
      // Las Páginas recién guardadas se sirven de Cache Storage desde ya.
      if (done.state === "listo") {
        setManifest((prev) =>
          prev
            ? { ...prev, pages: done.pages.map((p) => ({ ...p, url: pageKey(p.id) })) }
            : prev,
        );
      }
    } catch {
      setDownload({ ...download, state: "error" });
    }
    setDownloading(false);
  };

  const removeDownload = async () => {
    if (!download) return;
    await deleteDownload(download.chapterId);
    setDownload({ ...download, state: "pendiente", done: 0, bytes: 0 });
    // Sin copia local las Páginas vuelven al hotlink de origen: la clave del
    // proxy ya no está en Cache Storage y sin red daría placeholder.
    setManifest((prev) =>
      prev ? { ...prev, pages: prev.pages.map((p) => ({ ...p, url: sourceUrls.current[p.id] ?? p.url })) } : prev,
    );
  };

  const downloadLabel = !download
    ? "Descargar"
    : download.state === "listo"
      ? "Descargado · Borrar"
      : download.state === "desactualizado"
        ? "Desactualizado · Volver a descargar"
        : download.state === "descargando"
          ? `Descargando ${download.done}/${download.pages.length}`
          : download.state === "error"
            ? "Error · Reintentar"
            : "Descargar";

  const onError = (p: ManifestPage) => {
    beacon(p.id, manifest.chapter.id, p.url);
    setAttempts((prev) => ({ ...prev, [p.id]: { tries: (prev[p.id]?.tries ?? 0) + 1, bust: prev[p.id]?.bust ?? 0 } }));
  };

  const { prevChapter, nextChapter, chapters } = manifest;
  const number = chapterNumber.format(manifest.chapter.number);
  const seriesHref = `/series/${slug}`;
  const step = "max-sm:w-12 max-sm:px-0";
  const bar = "z-20 border-separator bg-background/90 backdrop-blur transition-transform duration-200 ease-out motion-reduce:transition-none";

  return (
    <div className="min-h-dvh bg-background">
      <header
        onFocus={() => setChrome(true)}
        className={`reader-bar sticky top-0 border-b ${bar} ${chrome ? "" : "-translate-y-full"}`}
      >
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center gap-1 px-2">
          {/* Todo el bloque vuelve a la Serie: la flecha sola era un blanco de 44 px fácil de fallar. */}
          <NextLink
            href={seriesHref}
            // El nombre accesible lleva el título y «Capítulo N · x/y», que cambian:
            // los flujos guardados anclan por testid.
            data-testid="lector-volver-serie"
            className="flex h-11 min-w-0 flex-1 items-center gap-1 rounded-3xl pr-3 outline-none transition-colors duration-100 hover:bg-default focus-visible:status-focused active:bg-default motion-reduce:transition-none md:h-10"
          >
            <span className="grid w-11 shrink-0 place-items-center md:w-10">
              <Icon d={BACK} />
            </span>
            <span className="min-w-0">
              <span className="sr-only">Volver a la Serie: </span>
              <span className="block truncate text-sm font-medium text-foreground">{manifest.series.title}</span>
              <span className="block text-xs text-muted tabular-nums" data-testid="lector-posicion">
                Capítulo {number} · {current + 1}/{pages.length}
              </span>
            </span>
          </NextLink>
          {/* Descarga (#34): solo con sesión, que es lo que exige el proxy. */}
          {loggedIn ? (
            <Button
              variant="ghost"
              size="lg"
              isPending={downloading}
              onPress={() =>
                void (download?.state === "listo" ? setConfirmDelete(true) : startDownload())
              }
              data-testid="lector-descarga"
              aria-label={`${downloadLabel}: Capítulo ${number}`}
              className="max-sm:w-12 max-sm:px-0"
            >
              <Icon d={DOWNLOAD} />
              <span className="max-sm:sr-only">{downloadLabel}</span>
            </Button>
          ) : null}
          <NextLink
            href="/"
            aria-label="Inicio"
            className={buttonVariants({ variant: "ghost", size: "lg", isIconOnly: true })}
          >
            <Icon d={HOME} />
          </NextLink>
          <ThemeToggle />
        </div>
        <div
          aria-hidden="true"
          className="absolute inset-x-0 -bottom-px h-0.5 origin-left bg-accent transition-transform duration-150 motion-reduce:transition-none"
          style={{ transform: `scaleX(${pages.length ? (current + 1) / pages.length : 0})` }}
        />
      </header>

      <main
        className="mx-auto w-full max-w-3xl"
        // Tocar la lectura muestra u oculta las barras; los botones de una Página rota no cuentan.
        onClick={(event) => {
          if (!(event.target as Element).closest("a, button")) setChrome((on) => !on);
        }}
      >
        {pages.map((p, i) => {
          const want = i >= current - BEHIND && i <= current + AHEAD;
          const { tries, bust } = attempts[p.id] ?? { tries: 0, bust: 0 };
          const broken = tries >= 2;
          // El cache-buster cambia en cada intento manual: con la misma URL el
          // navegador reutiliza el 404 cacheado y no vuelve a pedirla. Solo al
          // hotlink: una Descarga se sirve por pageId exacto, y añadirle query
          // haría fallar el match del SW y volver a pedir la Página al proxy.
          const local = p.url.startsWith("/api/offline/pages/");
          const src =
            tries === 1 && !local
              ? `${p.url}${p.url.includes("?") ? "&" : "?"}retry=${bust + 1}`
              : p.url;
          return (
            <figure
              key={p.id}
              ref={(el) => {
                figures.current[i] = el;
              }}
              data-testid={`pagina-${p.position}`}
              className="relative m-0 overflow-hidden bg-surface-secondary"
              style={{ aspectRatio: String(ratios[p.id] ?? DEFAULT_RATIO) }}
            >
              {broken ? (
                <div className="absolute inset-0 grid place-items-center">
                  <div className="flex flex-col items-center gap-3 px-4 text-center">
                    <p className="text-sm text-muted">No se pudo cargar la Página {p.position + 1}.</p>
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={() =>
                        setAttempts((prev) => ({
                          ...prev,
                          [p.id]: { tries: 1, bust: (prev[p.id]?.bust ?? 0) + 1 },
                        }))
                      }
                    >
                      Reintentar
                    </Button>
                  </div>
                </div>
              ) : want ? (
                <PageImg
                  src={src}
                  alt={`Página ${p.position + 1}`}
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="size-full object-cover"
                  onLoad={(event) => {
                    const img = event.currentTarget;
                    if (!img.naturalWidth) return;
                    const ratio = img.naturalWidth / img.naturalHeight;
                    idbPut(readerDb.current, "dims", p.id, ratio);
                    setRatios((prev) => (prev[p.id] === ratio ? prev : { ...prev, [p.id]: ratio }));
                  }}
                  onError={() => onError(p)}
                />
              ) : null}
            </figure>
          );
        })}

        <nav aria-label="Fin del Capítulo" className="mx-auto flex max-w-sm flex-col gap-3 px-4 pt-14 pb-28">
          <p className="text-center text-sm text-muted">
            {nextChapter ? `Fin del Capítulo ${number}` : "Es el último Capítulo publicado"}
          </p>
          {nextChapter ? (
            <NextLink
              href={chapterHref(nextChapter)}
              className={buttonVariants({ size: "lg", fullWidth: true })}
              data-testid="capitulo-siguiente"
            >
              Siguiente: Capítulo {chapterNumber.format(nextChapter.number)}
              <Icon d={FORWARD} />
            </NextLink>
          ) : (
            <NextLink href={seriesHref} className={buttonVariants({ size: "lg", fullWidth: true })}>
              Volver a la Serie
            </NextLink>
          )}
          <div className="flex gap-3">
            {prevChapter ? (
              <NextLink
                href={chapterHref(prevChapter)}
                className={buttonVariants({ variant: "secondary", size: "lg", className: "flex-1" })}
                data-testid="capitulo-anterior"
              >
                <Icon d={BACK} />
                Capítulo {chapterNumber.format(prevChapter.number)}
              </NextLink>
            ) : null}
            <Button variant="secondary" size="lg" className="flex-1" onPress={() => setListOpen(true)}>
              <Icon d={GRID} />
              Capítulos
            </Button>
          </div>
          {nextChapter ? (
            <NextLink
              href={seriesHref}
              className="mx-auto mt-2 rounded-sm text-sm text-muted underline underline-offset-4 hover:text-foreground"
            >
              Volver a la Serie
            </NextLink>
          ) : null}
        </nav>
      </main>

      <nav
        aria-label="Capítulos"
        onFocus={() => setChrome(true)}
        className={`fixed inset-x-0 bottom-0 border-t pb-[env(safe-area-inset-bottom)] ${bar} ${chrome ? "" : "translate-y-full"}`}
      >
        {/* En el móvil anterior y siguiente son flechas (el nombre accesible sigue ahí): el centro necesita el sitio. */}
        <div className="mx-auto flex h-16 w-full max-w-3xl items-center gap-2 px-3">
          {prevChapter ? (
            <NextLink
              href={chapterHref(prevChapter)}
              className={buttonVariants({ variant: "secondary", size: "lg", className: step })}
            >
              <Icon d={BACK} />
              <span className="max-sm:sr-only">Anterior</span>
            </NextLink>
          ) : (
            <Button variant="secondary" size="lg" isDisabled className={step}>
              <Icon d={BACK} />
              <span className="max-sm:sr-only">Anterior</span>
            </Button>
          )}
          <Button
            variant="ghost"
            size="lg"
            className="min-w-0 flex-1"
            aria-label={`Capítulo ${number}: ver todos los Capítulos`}
            onPress={() => setListOpen(true)}
          >
            <Icon d={GRID} />
            <span className="truncate tabular-nums">Capítulo {number}</span>
          </Button>
          {nextChapter ? (
            <NextLink href={chapterHref(nextChapter)} className={buttonVariants({ size: "lg", className: step })}>
              <span className="max-sm:sr-only">Siguiente</span>
              <Icon d={FORWARD} />
            </NextLink>
          ) : (
            <Button size="lg" isDisabled className={step}>
              <span className="max-sm:sr-only">Siguiente</span>
              <Icon d={FORWARD} />
            </Button>
          )}
        </div>
      </nav>

      <Drawer.Backdrop isOpen={listOpen} onOpenChange={setListOpen}>
        <Drawer.Content placement="bottom">
          <Drawer.Dialog className="sm:mx-auto sm:max-w-lg">
            <Drawer.Handle />
            <Drawer.CloseTrigger aria-label="Cerrar" />
            <Drawer.Header>
              <Drawer.Heading>Capítulos</Drawer.Heading>
              <p className="text-sm text-muted tabular-nums">
                {manifest.series.title} · {chapters.length} publicados
              </p>
            </Drawer.Header>
            <Drawer.Body>
              <ol className="relative grid grid-cols-5 gap-2 p-1 sm:grid-cols-6">
                {chapters.map((c) => {
                  const here = c.externalId === externalId;
                  // Leído (#42): señal y texto atenuado, como en la Serie; aquí no se marca a mano.
                  const isRead = read.has(c.externalId);
                  return (
                    <li key={c.externalId}>
                      <NextLink
                        href={chapterHref(c)}
                        prefetch={false}
                        ref={here ? centerInList : undefined}
                        aria-current={here ? "page" : undefined}
                        className={`grid h-11 place-items-center rounded-lg text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-overlay ${
                          here
                            ? "bg-accent font-semibold text-accent-foreground"
                            : `bg-surface-secondary hover:bg-surface-tertiary ${isRead ? "text-muted" : "text-foreground"}`
                        }`}
                      >
                        <span className="sr-only">Capítulo </span>
                        {/* Un solo hijo en flujo: en la rejilla, número y señal irían en filas distintas. */}
                        <span className="inline-flex items-center gap-0.5">
                          {isRead ? (
                            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" className="size-3 shrink-0">
                              <path d="M3 8.5 6.5 12 13 4.5" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          ) : null}
                          {chapterNumber.format(c.number)}
                        </span>
                        {isRead ? <span className="sr-only">, Leído</span> : null}
                      </NextLink>
                    </li>
                  );
                })}
              </ol>
            </Drawer.Body>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>

      <AlertDialog.Backdrop isOpen={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialog.Container>
          <AlertDialog.Dialog className="sm:max-w-[400px]">
            <AlertDialog.Header>
              <AlertDialog.Heading>¿Borrar esta Descarga?</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p>
                {manifest.series.title}, Capítulo {number}. Sin ella necesitas conexión para leerlo.
              </p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button slot="close" variant="tertiary">
                Cancelar
              </Button>
              <Button
                variant="danger"
                onPress={() => {
                  setConfirmDelete(false);
                  void removeDownload();
                }}
              >
                Borrar
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </div>
  );
}
