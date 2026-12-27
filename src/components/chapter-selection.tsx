"use client";

import { Button, Checkbox, toast } from "@heroui/react";
import { createContext, useContext, useEffect, useRef, useState } from "react";

import {
  type DownloadRecord,
  downloadChapter,
  listDownloads,
  markFailed,
  newDownload,
  purgeEpoch,
} from "@/lib/downloads";
import { offerInstall } from "@/lib/install";
import { dequeueDownloads, enqueueDownloads, failedMessage } from "@/lib/download-queue";
import { chapterNumber } from "@/lib/format";

/**
 * Modo de selección de la página de la Serie (#51). La selección se modela por
 * número de Capítulo, no por posición, para que «Rango» (tickets siguientes)
 * no dependa del orden ni de la agrupación por mes. La lista sigue pintándose
 * en el servidor: aquí viven el modo, el estado local de las Descargas y la barra.
 */
type ChapterInfo = { id: string; externalId: string; number: number };

type Selection = {
  active: boolean;
  selected: ReadonlySet<number>;
  /** Marcados que aún faltan por descargar: las manuales ya hechas no cuentan. */
  pending: number;
  /** Manifiesto local por `chapterId`: el estado no consulta a la Fuente. */
  records: ReadonlyMap<string, DownloadRecord>;
  /** Avance total de la cola en curso, o null si no hay descarga. */
  running: { done: number; total: number } | null;
  toggle: (number: number) => void;
  /** Atajos: reemplazan la selección por los números dados. */
  selectNumbers: (numbers: number[]) => void;
  /** Atajo Rango: null fuera de él; `anchor` es el Capítulo inicial ya tocado. */
  range: { anchor: number | null } | null;
  toggleRange: () => void;
  enter: () => void;
  /** Pulsación larga: entra al modo con ese Capítulo ya marcado. */
  enterWith: (number: number) => void;
  exit: () => void;
  start: () => void;
  /** Reintentar un Capítulo en Error (#55), dentro o fuera del modo de selección. */
  retry: (chapterId: string) => void;
};

const SelectionContext = createContext<Selection | null>(null);

function useSelection(): Selection {
  const context = useContext(SelectionContext);
  if (!context) throw new Error("Falta SelectionProvider");
  return context;
}

/** Una manual ya descargada no se vuelve a pedir: queda inactiva. */
const isLockedRecord = (record?: DownloadRecord) =>
  record?.origin === "manual" && record.state === "listo";

export function SelectionProvider({
  slug,
  title,
  chapters,
  children,
}: {
  slug: string;
  title: string;
  chapters: ChapterInfo[];
  children: React.ReactNode;
}) {
  const [active, setActive] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set());
  const [records, setRecords] = useState<ReadonlyMap<string, DownloadRecord>>(() => new Map());
  const [running, setRunning] = useState<{ done: number; total: number } | null>(null);
  const [range, setRange] = useState<{ anchor: number | null } | null>(null);
  const cancelled = useRef(false);

  // El estado por Capítulo se lee del dispositivo, no de la Fuente (#51).
  useEffect(() => {
    let alive = true;
    void listDownloads()
      .then((all) => {
        if (!alive) return;
        setRecords(new Map(all.filter((r) => r.slug === slug).map((r) => [r.chapterId, r])));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [slug]);

  const exit = () => {
    setActive(false);
    setRange(null);
    setSelected(new Set());
  };

  // `retrying`: Reintentar un Capítulo conserva su origen y no toca el modo ni la selección.
  const run = async (queue: ChapterInfo[], retrying = false) => {
    if (queue.length === 0 || running) return;
    cancelled.current = false;
    setRunning({ done: 0, total: queue.length });
    const epoch = purgeEpoch();
    // #56: la cola se guarda en el dispositivo para retomarla si se recarga la página.
    await enqueueDownloads(slug, title, queue);
    let failed = 0;
    for (const [index, chapter] of queue.entries()) {
      if (cancelled.current || epoch !== purgeEpoch()) break;
      try {
        const res = await fetch(
          `/api/series/${slug}/chapters/${encodeURIComponent(chapter.externalId)}/pages`,
        );
        if (!res.ok) throw new Error(String(res.status));
        const manifest = await res.json();
        // Cancelar mientras se pedía la lista: este Capítulo ya no empieza.
        if (cancelled.current || epoch !== purgeEpoch()) break;
        // Una automática seleccionada pasa a manual: newDownload es manual.
        const fresh = newDownload(slug, chapter.externalId, manifest);
        const done = await downloadChapter(
          retrying ? { ...fresh, origin: records.get(chapter.id)?.origin ?? "manual" } : fresh,
          (record) => setRecords((prev) => new Map(prev).set(record.chapterId, record)),
        );
        // La cuota llena ya tiene su propio aviso: no cuenta otra vez en el final.
        if (done.state === "error" && done.reason !== "cuota") failed++;
        if (done.state === "error" && done.reason === "cuota") {
          // Cuota llena (#35): rechazo claro con botón a Descargas para liberar espacio.
          toast.danger("No hay espacio en este dispositivo para guardar la Descarga", {
            timeout: 10000,
            actionProps: {
              children: "Descargas",
              variant: "secondary",
              onPress: () => {
                window.location.assign("/biblioteca#descargas");
              },
            },
          });
        }
      } catch {
        // Fallo sin resultado (lista de Páginas o almacenamiento): cuenta y queda en Error.
        failed++;
        if (epoch !== purgeEpoch()) break;
        const record = await markFailed(slug, chapter.externalId, chapter, title);
        if (record) setRecords((prev) => new Map(prev).set(chapter.id, record));
      }
      // Terminado (listo o en Error) sale de la cola guardada: no se repite al reabrir.
      await dequeueDownloads([chapter.id]);
      setRunning({ done: index + 1, total: queue.length });
    }
    // Cancelar: lo que no llegó a empezar tampoco debe reaparecer.
    await dequeueDownloads(queue.map((c) => c.id));
    setRunning(null);
    if (!retrying) exit();
    // Un fallo no detiene la cola: al terminar se avisa de cuántos fallaron.
    if (failed > 0) {
      toast.danger(failedMessage(failed), { timeout: 10000 });
    }
  };

  // Orden de lectura; las manuales ya descargadas no cuentan.
  const start = () => {
    const queue = chapters
      .filter((c) => selected.has(c.number) && !isLockedRecord(records.get(c.id)))
      .sort((a, b) => a.number - b.number);
    offerInstall("download", () => void run(queue));
  };

  const retry = (chapterId: string) => run(chapters.filter((c) => c.id === chapterId), true);

  // El contador sale de aquí y no de selected.size: los registros locales cargan
  // de forma asíncrona y una manual ya hecha puede marcarse antes de que lleguen.
  const pending = chapters.filter(
    (c) => selected.has(c.number) && !isLockedRecord(records.get(c.id)),
  ).length;

  const value: Selection = {
    active,
    selected,
    pending,
    records,
    running,
    range,
    toggleRange: () => setRange((r) => (r ? null : { anchor: null })),
    toggle: (number) => {
      if (range) {
        if (range.anchor === null) {
          setRange({ anchor: number });
          setSelected((prev) => new Set(prev).add(number));
        } else {
          // Por número de Capítulo, no por posición: igual con Recientes o Antiguos.
          const lo = Math.min(range.anchor, number);
          const hi = Math.max(range.anchor, number);
          setSelected((prev) => {
            const next = new Set(prev);
            for (const c of chapters) if (c.number >= lo && c.number <= hi) next.add(c.number);
            return next;
          });
          setRange(null);
        }
        return;
      }
      setSelected((prev) => {
        const next = new Set(prev);
        if (!next.delete(number)) next.add(number);
        return next;
      });
    },
    // Un atajo sale del Rango en curso: si no, el siguiente toque seguiría siendo un ancla.
    selectNumbers: (numbers) => {
      setRange(null);
      setSelected(new Set(numbers));
    },
    enter: () => setActive(true),
    enterWith: (number) => {
      setActive(true);
      setRange(null);
      setSelected(new Set([number]));
    },
    exit: () => {
      cancelled.current = true;
      exit();
    },
    start: () => void start(),
    retry: (chapterId) => void retry(chapterId),
  };

  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}

/** «Seleccionar» encima de la lista; fuera del modo es lo único que cambia. */
export function SelectButton() {
  const { active, enter } = useSelection();
  if (active) return null;
  return (
    <Button
      size="sm"
      variant="secondary"
      onPress={enter}
      className="relative after:absolute after:inset-x-0 after:-inset-y-1 after:content-['']"
    >
      Seleccionar
    </Button>
  );
}

const HOLD_MS = 500;

/**
 * Casilla de un Capítulo en la lista. Fuera del modo, mantener pulsado (táctil o
 * lápiz) entra al modo con este Capítulo marcado y la suelta no abre el Capítulo.
 * ponytail: el ratón no lo dispara; en escritorio se usa «Seleccionar».
 */
export function ChapterItem({
  number,
  className,
  children,
}: {
  number: number;
  className?: string;
  children: React.ReactNode;
}) {
  const { active, enterWith } = useSelection();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fired = useRef(false);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  return (
    <li
      className={className}
      data-selecting={active || undefined}
      onPointerDown={(event) => {
        fired.current = false;
        if (active || event.pointerType === "mouse") return;
        stop();
        timer.current = setTimeout(() => {
          fired.current = true;
          enterWith(number);
        }, HOLD_MS);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      // El menú contextual del móvil no debe saltar sobre una pulsación larga.
      onContextMenu={(event) => {
        if (fired.current) event.preventDefault();
      }}
      // La suelta de una pulsación larga no debe abrir el Capítulo (el enlace recibe el click).
      onClickCapture={(event) => {
        if (!fired.current) return;
        fired.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {children}
    </li>
  );
}

/** Atajos del modo de selección (#54): marcan por número de Capítulo, nunca por posición. */
export function SelectionShortcuts({
  chapters,
  readIds,
  progressId,
}: {
  chapters: ChapterInfo[];
  /** `id` de los Capítulos Leídos del Usuario (viene del servidor). */
  readIds: string[];
  /** `id` del Capítulo donde va el Usuario (su Progreso), o null si no tiene. */
  progressId: string | null;
}) {
  const { active, selectNumbers, range, toggleRange } = useSelection();
  if (!active) return null;
  const read = new Set(readIds);
  const current = chapters.find((c) => c.id === progressId);
  return (
    <div role="group" aria-label="Atajos de selección" className="flex flex-wrap gap-2">
      <Button size="sm" variant="secondary" onPress={() => selectNumbers(chapters.map((c) => c.number))}>
        Todos
      </Button>
      <Button
        size="sm"
        variant="secondary"
        onPress={() => selectNumbers(chapters.filter((c) => !read.has(c.id)).map((c) => c.number))}
      >
        Los que no he leído
      </Button>
      {current ? (
        <Button
          size="sm"
          variant="secondary"
          onPress={() => selectNumbers(chapters.filter((c) => c.number >= current.number).map((c) => c.number))}
        >
          Del Capítulo donde voy en adelante
        </Button>
      ) : null}
      <Button size="sm" variant={range ? "primary" : "secondary"} aria-pressed={range !== null} onPress={toggleRange}>
        Rango
      </Button>
      {range ? (
        <p role="status" className="w-full text-sm text-muted">
          {range.anchor === null ? "Toca el Capítulo inicial" : "Toca el Capítulo final"}
        </p>
      ) : null}
    </div>
  );
}

/** Casilla que cubre la tarjeta del Capítulo mientras dura el modo. */
export function ChapterPick({
  id,
  number,
  label,
}: {
  id: string;
  number: number;
  label: string;
}) {
  const { active, selected, records, toggle } = useSelection();
  if (!active) return null;
  const locked = isLockedRecord(records.get(id));
  return (
    <Checkbox
      aria-label={label}
      isDisabled={locked}
      isSelected={locked || selected.has(number)}
      onChange={() => toggle(number)}
      className="absolute inset-0 z-10 cursor-pointer rounded-xl data-[selected=true]:shadow-[inset_0_0_0_2px_var(--accent)]"
    >
      <Checkbox.Content className="flex size-full items-start justify-end p-2">
        {/* Fondo opaco: en «Nuevo» la casilla es del color del acento y el recuadro se perdería. */}
        <Checkbox.Control className="bg-background">
          <Checkbox.Indicator />
        </Checkbox.Control>
      </Checkbox.Content>
    </Checkbox>
  );
}

/** Estado del Capítulo leído del manifiesto local; nada si nunca se descargó. */
export function ChapterState({ id, externalId }: { id: string; externalId: string }) {
  const { records, retry, running } = useSelection();
  const record = records.get(id);
  if (!record) return null;
  if (record.state === "error") {
    // Reintentar vive junto al Error (#55); el span del resto de estados no recibe toques.
    return (
      <span
        data-testid={`capitulo-estado-${externalId}`}
        className="tile-state absolute right-1 bottom-0.5 z-20 flex items-center gap-0.5 text-xs text-danger tabular-nums"
      >
        Error
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          isDisabled={running !== null}
          // Área táctil de 44 px sin cambiar el tamaño visual (DESIGN.md §Interaction).
          className="relative size-6 min-w-6 after:absolute after:-inset-2.5 after:content-['']"
          aria-label={`Reintentar Capítulo ${chapterNumber.format(record.number)}`}
          onPress={() => retry(id)}
        >
          <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" viewBox="0 0 24 24">
            <path d="M21 12a9 9 0 1 1-3-6.7M21 4v5h-5" />
          </svg>
        </Button>
      </span>
    );
  }
  const text =
    record.state === "listo"
      ? record.origin === "auto"
        ? "Automática"
        : "Descargado"
      : record.state === "descargando"
        ? `${record.done}/${record.pages.length}`
        : record.state === "desactualizado"
          ? "Desactualizado"
          : "Pendiente";
  return (
    <span
      data-testid={`capitulo-estado-${externalId}`}
      className="tile-state pointer-events-none absolute right-1 bottom-2.5 left-2.5 truncate text-xs leading-none text-current tabular-nums lg:left-3"
    >
      {text}
    </span>
  );
}

const MIB = 1024 * 1024;
/** Máximo conocido por Capítulo real (1,4 a 7,8 MiB, offline-pwa.md): la estimación avisa con el peor caso. */
const MAX_CHAPTER_BYTES = 7.8 * MIB;

/** Barra fija inferior: Descargar (N) y Cancelar, con el avance total mientras corre. */
export function SelectionBar() {
  const { active, pending, running, exit, start } = useSelection();
  const count = pending;
  // #57: espacio libre = cuota menos uso; null si el dispositivo no lo reporta (entonces no se avisa).
  const [free, setFree] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return;
    // Sin dato fresco no se avisa: evita comparar la selección nueva con un espacio viejo.
    setFree(null);
    let alive = true;
    void navigator.storage
      ?.estimate?.()
      .then(({ quota, usage }) => {
        if (alive && quota !== undefined && usage !== undefined) setFree(quota - usage);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [active, count]);
  if (!active) return null;
  const estimate = count * MAX_CHAPTER_BYTES;
  const warn = free !== null && estimate > free;
  const mib = (bytes: number) =>
    Math.max(0, bytes / MIB).toLocaleString("es", { maximumFractionDigits: 0 });
  return (
    <>
    {/* La barra es fija: sin este hueco tapa los últimos Capítulos y no se pueden alcanzar. */}
    <div aria-hidden="true" className={warn ? "h-36 lg:col-span-full" : "h-20 lg:col-span-full"} />
    <div
      data-testid="descarga-barra"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-separator bg-overlay pb-[env(safe-area-inset-bottom)] shadow-overlay"
    >
      {free !== null && estimate > free ? (
        <p
          role="status"
          data-testid="descarga-aviso-espacio"
          className="mx-auto w-full max-w-6xl px-4 pt-3 text-sm sm:px-6"
        >
          Puede que no quepa: en el peor caso la selección pesa hasta {mib(estimate)} MiB y quedan {mib(free)} MiB libres.
        </p>
      ) : null}
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Button variant="tertiary" onPress={exit}>
          Cancelar
        </Button>
        {running ? (
          <p role="status" className="text-center text-sm text-muted tabular-nums">
            Descargando{" "}
            <span className="whitespace-nowrap">
              {Math.min(running.done + 1, running.total)} de {running.total}
            </span>
          </p>
        ) : null}
        <Button isDisabled={count === 0 || running !== null} onPress={start}>
          Descargar ({count})
        </Button>
      </div>
    </div>
    </>
  );
}
