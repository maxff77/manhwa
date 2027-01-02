import { ReticleDev } from './reticle-dev';
import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";

import { SITE_URL } from "@/lib/site";

import { Providers } from "./providers";
import "./globals.css";

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist-sans",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Suki",
    template: "%s · Suki",
  },
  description: "Catálogo, lector webtoon y biblioteca personal de manhwa en español.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Suki", statusBarStyle: "default" },
  icons: { icon: "/icon.svg", apple: "/apple-touch-icon.png" },
};

// theme-color por modo, convertido de los tokens de globals.css a sRGB:
// el canvas claro oklch(97.02% 0 0) es #f5f5f5 y el oscuro oklch(12% 0 0) es
// #060606. Safari iOS lo usa en la barra; el manifest lleva el claro.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f5f5" },
    { media: "(prefers-color-scheme: dark)", color: "#060606" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es" suppressHydrationWarning>
      <body className={`${geist.variable} bg-background font-sans text-foreground antialiased`}>{process.env.NEXT_PUBLIC_RETICLE_TOKEN ? <ReticleDev /> : null}
        <Providers>{children}</Providers>
        {/* Estadísticas (#116): vacío si Umami no está configurado. */}
        <script src="/estadisticas" async />
      </body>
    </html>
  );
}
