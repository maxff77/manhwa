"use client";

import { Button, Checkbox, toast } from "@heroui/react";
import { createContext, useContext, useEffect, useRef, useState } from "react";

import {
  type DownloadRecord,
  downloadChapter,
  listDownloads,
  newDownload,
} from "@/lib/downloads";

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
  enter: () => void;
  exit: () => void;
  start: () => void;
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
  chapters,
  children,
}: {
  slug: string;
  chapters: ChapterInfo[];
  children: React.ReactNode;
}) {
  const [active, setActive] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set());
  const [records, setRecords] = useState<ReadonlyMap<string, DownloadRecord>>(() => new Map());
  const [running, setRunning] = useState<{ done: number; total: number } | null>(null);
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
    setSelected(new Set());
  };

  const start = async () => {
    // Orden de lectura; las manuales ya descargadas no cuentan.
    const queue = chapters
      .filter((c) => selected.has(c.number) && !isLockedRecord(records.get(c.id)))
      .sort((a, b) => a.number - b.number);
    if (queue.length === 0 || running) return;
    cancelled.current = false;
    setRunning({ done: 0, total: queue.length });
    for (const [index, chapter] of queue.entries()) {
      if (cancelled.current) break;
      try {
        const res = await fetch(
          `/api/series/${slug}/chapters/${encodeURIComponent(chapter.externalId)}/pages`,
        );
        if (!res.ok) throw new Error(String(res.status));
        const manifest = await res.json();
        // Una automática seleccionada pasa a manual: newDownload es manual.
        const done = await downloadChapter(newDownload(slug, chapter.externalId, manifest), (record) =>
          setRecords((prev) => new Map(prev).set(record.chapterId, record)),
        );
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
        } else if (done.state === "error") {
          // downloadChapter devuelve `error` sin lanzar cuando falla una Página: no puede ser silencioso.
          toast.danger(`No se pudo descargar el Capítulo ${chapter.number}. Inténtalo de nuevo.`);
        }
      } catch {
        // ponytail: el estado de error y «Reintentar» llegan con el ticket de fallos de #50;
        // mientras, el fallo no pasa en silencio (DESIGN.md: un fallo nunca es silencioso).
        toast.danger(`No se pudo descargar el Capítulo ${chapter.number}. Inténtalo de nuevo.`);
      }
      setRunning({ done: index + 1, total: queue.length });
    }
    setRunning(null);
    exit();
  };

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
    toggle: (number) =>
      setSelected((prev) => {
        const next = new Set(prev);
        if (!next.delete(number)) next.add(number);
        return next;
      }),
    enter: () => setActive(true),
    exit: () => {
      cancelled.current = true;
      exit();
    },
    start: () => void start(),
  };

  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}

/** «Seleccionar» encima de la lista; fuera del modo es lo único que cambia. */
export function SelectButton() {
  const { active, enter } = useSelection();
  if (active) return null;
  return (
    <Button size="sm" variant="secondary" onPress={enter}>
      Seleccionar
    </Button>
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
      className="absolute inset-0 z-10 cursor-pointer rounded-lg bg-background/50"
    >
      <Checkbox.Content className="flex size-full items-start justify-end p-2">
        <Checkbox.Control>
          <Checkbox.Indicator />
        </Checkbox.Control>
      </Checkbox.Content>
    </Checkbox>
  );
}

/** Estado del Capítulo leído del manifiesto local; nada si nunca se descargó. */
export function ChapterState({ id, externalId }: { id: string; externalId: string }) {
  const { records } = useSelection();
  const record = records.get(id);
  if (!record) return null;
  const text =
    record.state === "listo"
      ? record.origin === "auto"
        ? "Automática"
        : "Descargado"
      : record.state === "descargando"
        ? `${record.done}/${record.pages.length}`
        : record.state === "desactualizado"
          ? "Desactualizado"
          : record.state === "error"
            ? "Error"
            : "Pendiente";
  return (
    <span
      data-testid={`capitulo-estado-${externalId}`}
      className="pointer-events-none absolute right-2 bottom-1.5 text-xs text-current tabular-nums"
    >
      {text}
    </span>
  );
}

/** Barra fija inferior: Descargar (N) y Cancelar, con el avance total mientras corre. */
export function SelectionBar() {
  const { active, pending, running, exit, start } = useSelection();
  if (!active) return null;
  const count = pending;
  return (
    <div
      data-testid="descarga-barra"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-separator bg-overlay pb-[env(safe-area-inset-bottom)] shadow-overlay"
    >
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Button variant="tertiary" onPress={exit}>
          Cancelar
        </Button>
        {running ? (
          <p role="status" className="text-sm text-muted tabular-nums">
            Descargando {Math.min(running.done + 1, running.total)} de {running.total}
          </p>
        ) : null}
        <Button isDisabled={count === 0 || running !== null} onPress={start}>
          Descargar ({count})
        </Button>
      </div>
    </div>
  );
}
