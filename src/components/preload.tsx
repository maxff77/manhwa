"use client";

import { useEffect } from "react";

import { preloadNext } from "@/lib/downloads";
import { flushProgress, rememberSession } from "@/lib/progress-queue";

/**
 * Trabajo de arranque de la app. No pinta nada: Precarga automática (#35) y
 * vaciado de la cola de Progreso (#36) al abrir, al volver la red y al volver
 * a la pestaña.
 */
export function Preload() {
  useEffect(() => {
    // ponytail: best-effort; un fallo de red o de almacenamiento no debe romper la página.
    void preloadNext().catch(() => {});
    void rememberSession();
    void flushProgress();
    const onVisible = () => {
      if (document.visibilityState === "visible") void flushProgress();
    };
    const onOnline = () => void flushProgress();
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return null;
}
