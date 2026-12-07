"use client";

import { Toast } from "@heroui/react";
import { ThemeProvider } from "next-themes";

import { ServiceWorker } from "@/components/service-worker";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      {/* Registro del service worker (#32); sus decisiones viven en el componente. */}
      <ServiceWorker>{children}</ServiceWorker>
      {/* Avisos con acción, como «Quitada · Deshacer» de las Colecciones (#49). */}
      <Toast.Provider />
    </ThemeProvider>
  );
}
