"use client";

import { Toast } from "@heroui/react";
import { ThemeProvider } from "next-themes";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      {children}
      {/* Avisos con acción, como «Quitada · Deshacer» de las Colecciones (#49). */}
      <Toast.Provider />
    </ThemeProvider>
  );
}
