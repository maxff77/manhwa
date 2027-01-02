/**
 * Acciones que se cuentan en Umami (#117). Viaja el nombre y la página (limpia, ver /estadisticas): nada del Usuario ni de lo escrito.
 * Sin Umami configurado la cola no la lee nadie; en un dispositivo excluido el rastreador no envía.
 */
export type Action =
  | "cuenta-creada"
  | "seguimiento"
  | "capitulo-empezado"
  | "capitulo-terminado"
  | "busqueda"
  | "descarga-pedida"
  | "app-instalada";

declare global {
  interface Window {
    umami?: { track: (name: string) => void };
    /** Lo ocurrido antes de que cargara el rastreador; lo vacía /estadisticas. */
    sukiPending?: string[];
  }
}

// ponytail: la cola vive en memoria; recargar antes de que cargue el rastreador pierde la acción.
export function track(action: Action) {
  if (window.umami) window.umami.track(action);
  else (window.sukiPending ??= []).push(action);
}
