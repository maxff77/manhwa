import type { Metadata } from "next";

import { Reader } from "@/components/reader";

// Shell del lector precacheado (#32, v1.md): una sola página estática que el
// service worker sirve para cualquier /series/<slug>/capitulo/<externalId> sin
// conexión. El Reader toma slug y externalId de la URL, no de props del
// servidor: por eso este shell vale para todos los Capítulos.
export const dynamic = "force-static";

export const metadata: Metadata = { title: "Capítulo" };

export default function ReaderShell() {
  return <Reader />;
}
