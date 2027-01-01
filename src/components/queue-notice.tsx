"use client";

import { Button, ProgressBar } from "@heroui/react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { cancelDownloads, type QueueState, useDownloadQueue } from "@/lib/download-queue";
import { exitMs } from "@/lib/motion";

const READER = /^\/series\/[^/]+\/capitulo\//;

/** Avance de toda la Cola con su botón para cancelarla; con `queue` null queda solo la región viva. */
export function QueueProgress({ queue, cancelLabel }: { queue: QueueState | null; cancelLabel: string }) {
  return (
    <div className={queue ? "mx-auto flex w-full max-w-6xl items-center gap-3 px-4 py-3 sm:px-6" : undefined}>
      <div className="min-w-0 flex-1">
        {/* Siempre montada: una región viva que nace con texto no se anuncia. Sin role="status", para no
            sumar uno a las pantallas que ya tienen el suyo. */}
        <p aria-live="polite" aria-atomic="true" data-testid="cola-avance" className="text-sm tabular-nums">
          {queue ? `Descargando ${Math.min(queue.done + 1, queue.total)} de ${queue.total}` : null}
        </p>
        {queue ? (
          <ProgressBar
            aria-label="Avance de la Cola de descarga"
            size="sm"
            value={queue.done}
            maxValue={queue.total}
            valueLabel={`${queue.done} de ${queue.total} descargados`}
            className="mt-2"
          >
            <ProgressBar.Track>
              {/* HeroUI anima el ancho: aquí va entero y solo se escala. */}
              <ProgressBar.Fill
                className="w-full! origin-left transition-[transform] duration-200 motion-reduce:transition-none"
                style={{ transform: `scaleX(${queue.done / queue.total})` }}
              />
            </ProgressBar.Track>
          </ProgressBar>
        ) : null}
      </div>
      {queue ? (
        <Button variant="tertiary" className="min-h-11" onPress={cancelDownloads}>
          {cancelLabel}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Aviso global de la Cola de descarga (#109): avance y Cancelar en todas las
 * pantallas salvo el lector. Donde está la barra de selección de la Serie se
 * oculta: las dos son fijas abajo y esa ya da el avance y Cancelar.
 */
export function QueueNotice() {
  const pathname = usePathname();
  const queue = useDownloadQueue();
  // Al vaciarse la Cola el aviso aún se pinta mientras sale.
  const [shown, setShown] = useState(queue);
  if (queue && queue !== shown) setShown(queue);
  useEffect(() => {
    if (queue) return;
    const timer = setTimeout(() => setShown(null), exitMs());
    return () => clearTimeout(timer);
  }, [queue]);
  if (READER.test(pathname)) return null;
  return (
    <div data-testid="cola-aviso" className="[body:has([data-testid=descarga-barra])_&]:hidden">
      {/* La barra es fija: sin este hueco taparía el pie. */}
      {shown ? <div aria-hidden="true" className="h-24" /> : null}
      <div
        className={
          shown
            ? `fixed inset-x-0 bottom-0 z-30 border-t border-separator bg-overlay pb-[env(safe-area-inset-bottom)] shadow-overlay transition-[translate,opacity] duration-200 motion-reduce:transition-none ${queue ? "" : "pointer-events-none translate-y-full opacity-0"}`
            : "sr-only"
        }
      >
        <QueueProgress queue={shown} cancelLabel="Cancelar" />
      </div>
    </div>
  );
}
