"use client";

import { SerwistProvider } from "@serwist/turbopack/react";
import { useEffect, useState } from "react";

/**
 * Registro del service worker (#32), solo en producción: en desarrollo Turbopack
 * recompila sin parar y un SW activo serviría bundles viejos.
 *
 * El montaje se decide en el cliente porque `navigator.serviceWorker` puede no
 * existir o estar bloqueado. Medido con Playwright (`serviceWorkers: "block"`):
 * `register()` RESUELVE undefined en vez de rechazar, y `SerwistProvider` lee
 * después `registration.waiting` → error de página en cada test. Por eso el
 * sondeo es un registro real, no `getRegistration()` (que también resuelve).
 */
export function ServiceWorker({ children }: { children: React.ReactNode }) {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    // ponytail: registrar aquí y dejar que SerwistProvider reutilice el registro;
    // register() con la misma URL y scope devuelve el existente, no crea otro SW.
    navigator.serviceWorker.register("/serwist/sw.js", { scope: "/", type: "module" }).then(
      (registration) => setEnabled(Boolean(registration)),
      () => setEnabled(false),
    );
  }, []);

  if (!enabled) return <>{children}</>;

  return (
    // cacheOnNavigation=false: el spec decide qué se cachea por ruta, no toda
    // navegación. reloadOnOnline=false: recargar al volver la red perdería la
    // posición de lectura y el estado de formularios.
    <SerwistProvider
      swUrl="/serwist/sw.js"
      cacheOnNavigation={false}
      reloadOnOnline={false}
    >
      {children}
    </SerwistProvider>
  );
}