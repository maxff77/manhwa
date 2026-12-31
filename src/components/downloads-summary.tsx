"use client";

import NextLink from "next/link";

import { formatBytes, useDownloads, useDownloadsFailed } from "@/lib/downloads";
import { countLabel } from "@/lib/format";

/** Resumen de las Descargas en la Biblioteca (#108): toda la tarjeta lleva a la pantalla. */
export function DownloadsSummary() {
  const rows = useDownloads();
  const failed = useDownloadsFailed();
  const summary = failed
    ? "No se pudieron leer tus Descargas"
    : !rows
      ? "Ver tus Descargas"
      : rows.length === 0
        ? "Aún no has descargado ningún Capítulo"
        : `${countLabel(rows.length)} · ${formatBytes(rows.reduce((sum, r) => sum + r.bytes, 0))}`;

  return (
    <section id="descargas" aria-labelledby="descargas-title" className="flex flex-col gap-4">
      <h2 id="descargas-title" className="text-xl font-semibold tracking-tight">
        Descargas
      </h2>
      <NextLink
        href="/descargas"
        data-testid="descargas-resumen"
        className="flex min-h-16 max-w-xl items-center justify-between gap-4 rounded-2xl bg-surface px-5 py-3 text-sm tabular-nums shadow-surface outline-none focus-visible:status-focused active:bg-default"
      >
        <span>{summary}</span>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0">
          <path d="m9 18 6-6-6-6" />
        </svg>
      </NextLink>
    </section>
  );
}
