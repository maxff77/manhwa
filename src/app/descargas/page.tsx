import type { Metadata } from "next";

import { DownloadsSection } from "@/components/downloads-section";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

// Estática a propósito: el service worker la precachea y abre sin conexión aunque
// no se haya visitado (#108). Lo que muestra es estado del dispositivo.
export const dynamic = "force-static";

export const metadata: Metadata = { title: "Descargas" };

export default function DescargasPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      {/* Sin sesión que leer: una página precacheada no puede resolverla. */}
      <SiteHeader back={{ href: "/biblioteca", label: "Biblioteca" }} account={false} />
      <main
        id="contenido"
        className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 pt-8 pb-16 sm:px-6 sm:pt-10"
      >
        <h1 className="text-3xl font-semibold tracking-tight">Descargas</h1>
        <DownloadsSection />
      </main>
      <SiteFooter />
    </div>
  );
}
