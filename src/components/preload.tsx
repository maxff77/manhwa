"use client";

import { toast } from "@heroui/react";
import { useEffect } from "react";

import {
  failedMessage,
  listDownloadQueue,
  resumeDownloadQueue,
  setQueueNotifier,
} from "@/lib/download-queue";
import { listDownloads, preloadNext, REASON_LABEL, refreshReadMarks, saveCover } from "@/lib/downloads";
import { flushProgress } from "@/lib/progress-queue";

/**
 * Trabajo de arranque de la app. No pinta nada: Precarga automática (#35) y
 * vaciado de la cola de Progreso (#36) al abrir, al volver la red y al volver
 * a la pestaña.
 */
export function Preload() {
  useEffect(() => {
    // ponytail: best-effort; un fallo de red o de almacenamiento no debe romper la página.
    // #56: con cola manual pendiente la Precarga automática no corre; se decide al abrir.
    void listDownloadQueue()
      .then((pending) => (pending.length === 0 ? preloadNext() : undefined))
      .catch(() => {});
    setQueueNotifier({
      failed: (count, reason) =>
        toast.danger(failedMessage(count), {
          timeout: 10000,
          description: reason ? REASON_LABEL[reason] : undefined,
        }),
      // Cuota llena (#35): rechazo claro con botón a Descargas para liberar espacio.
      quota: () =>
        toast.danger("No hay espacio en este dispositivo para guardar la Descarga", {
          timeout: 10000,
          actionProps: {
            children: "Descargas",
            variant: "secondary",
            onPress: () => {
              window.location.assign("/descargas");
            },
          },
        }),
    });
    // #56: la cola de descarga guardada continúa sola con un aviso visible.
    void resumeDownloadQueue((count) =>
      toast(count === 1 ? "Retomando la descarga de 1 Capítulo" : `Retomando la descarga de ${count} Capítulos`),
    ).catch(() => {});
    // Leídos de lo descargado, para distinguirlos sin conexión (#108), y las
    // portadas que falten a las Descargas anteriores (#112).
    const refreshRead = () =>
      void listDownloads()
        .then((rows) => {
          for (const slug of new Set(rows.map((r) => r.slug))) void saveCover(slug);
          return refreshReadMarks(rows.map((r) => r.slug));
        })
        .catch(() => {});
    // Primero se envía lo pendiente: el Progreso que se trae después ya lo incluye.
    const sync = () => void flushProgress().then(refreshRead);
    sync();
    const onVisible = () => {
      if (document.visibilityState === "visible") void flushProgress();
    };
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return null;
}
