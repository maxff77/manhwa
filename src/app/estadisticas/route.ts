import { umamiConfig } from "@/lib/analytics";

export const dynamic = "force-dynamic";

/**
 * Corre en el navegador: llega como texto, así que no puede usar nada de fuera de sí misma.
 * Carga el rastreador de Umami y limpia cada visita antes de que salga.
 */
function install(src: string, websiteId: string) {
  let last = "";
  // Solo quedan los utm_*.
  const clean = (raw: string) => {
    if (!raw) return raw;
    const url = new URL(raw, location.origin);
    for (const key of [...url.searchParams.keys()]) if (!key.startsWith("utm_")) url.searchParams.delete(key);
    url.hash = "";
    return url.origin === location.origin ? url.pathname + url.search : url.href;
  };
  // La clave de un enlace compartido y el id de una Colección van en la ruta: no salen.
  const hide = (url: string) => url.replace(/^(\/compartida|\/biblioteca\/colecciones)\/[^?]*/, "$1");
  Object.assign(window, {
    sukiBeforeSend(_type: string, payload: { url: string; referrer: string; title?: string; name?: string }) {
      const page = clean(payload.url);
      const referrer = clean(payload.referrer);
      // El rastreador cuenta cada cambio de dirección, también de ancla o filtros: aquí es la misma página.
      // Se compara antes de ocultar, o dos Colecciones distintas contarían como una.
      if (!payload.name) {
        if (page === last) return null;
        last = page;
      }
      // El título de esas páginas lleva el nombre que un Usuario puso a su Colección.
      if (hide(page) !== page || hide(referrer) !== referrer) delete payload.title;
      return { ...payload, url: hide(page), referrer: hide(referrer) };
    },
  });
  const script = document.createElement("script");
  script.src = src;
  script.dataset.websiteId = websiteId;
  script.dataset.beforeSend = "sukiBeforeSend";
  // Las acciones de antes de cargar (src/lib/track.ts).
  script.onload = () => {
    for (const name of window.sukiPending?.splice(0) ?? []) window.umami?.track(name);
  };
  document.head.append(script);
}

export function GET() {
  const config = umamiConfig();
  const body = config ? `(${install})(${JSON.stringify(config.src)}, ${JSON.stringify(config.websiteId)});` : "";
  return new Response(body, {
    headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" },
  });
}
