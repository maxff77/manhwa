"use client";

import { useEffect } from "react";

import { preloadNext } from "@/lib/downloads";

/** Dispara la Precarga automática (#35) al abrir la app. No pinta nada. */
export function Preload() {
  useEffect(() => {
    // ponytail: best-effort; un fallo de red o de almacenamiento no debe romper la página.
    void preloadNext().catch(() => {});
  }, []);
  return null;
}
