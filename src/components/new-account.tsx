"use client";

import { useEffect } from "react";

import { track } from "@/lib/track";

/** Cuenta creada con Google o Discord (#117). La marca sale de la dirección: recargar no repite. */
export function NewAccount() {
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("alta")) return;
    url.searchParams.delete("alta");
    window.history.replaceState(null, "", url);
    track("cuenta-creada");
  }, []);
  return null;
}
