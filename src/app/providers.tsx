"use client";

import { Toast } from "@heroui/react";
import { ThemeProvider } from "next-themes";

import { InstallInvite } from "@/components/install-invite";
import { Preload } from "@/components/preload";
import { QueueNotice } from "@/components/queue-notice";
import { ServiceWorker } from "@/components/service-worker";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      {/* Registro del service worker (#32); sus decisiones viven en el componente. */}
      <ServiceWorker>{children}</ServiceWorker>
      {/* Avance de la Cola de descarga con Cancelar (#109). */}
      <QueueNotice />
      {/* Precarga automática (#35): opt-in, solo Wi-Fi. */}
      <Preload />
      {/* Avisos con acción, como «Quitada · Deshacer» de las Colecciones (#49). */}
      <Toast.Provider />
      {/* Invitación a instalar la PWA, solo en móvil. */}
      <InstallInvite />
    </ThemeProvider>
  );
}
