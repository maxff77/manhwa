"use client";

import { useEffect, useState } from "react";

import { COVERS_CACHE, type DownloadRecord } from "@/lib/downloads";
import { coverUrl } from "@/lib/image-url";

/**
 * Portada guardada en el dispositivo (#112); sin ella, la inicial de la Serie.
 * `rows` cambia con cada aviso del estado de Descargas: si aún no había portada
 * se vuelve a mirar.
 */
export function SeriesCover({ slug, title, rows }: { slug: string; title: string; rows: DownloadRecord[] | null }) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    if (src) return;
    let alive = true;
    void caches
      .open(COVERS_CACHE)
      .then((cache) => cache.match(coverUrl(slug)))
      .then(async (hit) => {
        const blob = await hit?.blob();
        if (blob && alive) setSrc(URL.createObjectURL(blob));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [slug, rows, src]);

  useEffect(() => () => void (src && URL.revokeObjectURL(src)), [src]);

  return (
    <span className="grid aspect-7/12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-surface-tertiary">
      {src ? (
        <img src={src} alt="" className="size-full object-cover" />
      ) : (
        <span aria-hidden="true" data-testid="sin-portada" className="text-lg font-semibold text-muted">
          {title.replace(/^[^\p{L}\p{N}]+/u, "").charAt(0) || "?"}
        </span>
      )}
    </span>
  );
}
