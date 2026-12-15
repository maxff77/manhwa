/**
 * URLs propias de las imágenes de lectura online (#60, #61). La URL de origen vive en
 * la base de datos; la propia se calcula al responder, así que si la Fuente
 * cambia de CDN solo cambia el proxy, no los datos.
 */
export const pageUrl = (pageId: string) => `/api/pages/${encodeURIComponent(pageId)}`;

export const coverUrl = (slug: string) => `/api/covers/${encodeURIComponent(slug)}`;

/** URL propia de la portada, o null si la Serie no tiene portada de origen. */
export const coverOf = (slug: string, source: string | null) => (source ? coverUrl(slug) : null);

/** Filas con `slug` y `coverUrl` de origen → `coverUrl` propia. */
export const ownCovers = <T extends { slug: string; coverUrl: string | null }>(rows: T[]) =>
  rows.map((row) => ({ ...row, coverUrl: coverOf(row.slug, row.coverUrl) }));

/**
 * URL absoluta de la portada propia (og:image exige absoluta).
 * ponytail: reutiliza BETTER_AUTH_URL como origen del sitio y cae a localhost si
 * falta; en producción sin esa variable og:image apuntaría a localhost. Una
 * variable propia (p. ej. SITE_URL) si el origen público llega a diferir.
 */
export const coverAbsoluteUrl = (slug: string) =>
  new URL(coverUrl(slug), process.env.BETTER_AUTH_URL ?? "http://localhost:3000").href;

/**
 * Reenvía en streaming una imagen de la Fuente (Páginas y portadas): sin guardar
 * ni bufferizar, caché larga solo del navegador. 502 si la Fuente no la entrega.
 * El llamante resuelve `sourceUrl` desde la base: nunca viene de la petición.
 */
export async function streamImage(sourceUrl: string, what: "Página" | "portada"): Promise<Response> {
  const upstream = await fetch(sourceUrl, {
    cache: "no-store",
    // Ruta pública: sin tope, una Fuente lenta dejaría conexiones abiertas.
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!upstream?.ok || !upstream.body) {
    return Response.json({ error: `La Fuente no entregó la ${what}` }, { status: 502 });
  }
  return new Response(upstream.body, {
    headers: {
      "Content-Type": upstream.headers.get("content-type") ?? "application/octet-stream",
      // Ni el id de Página ni el slug cambian al re-sincronizar (solo la URL de origen): no es immutable y la vida es acotada, una imagen cambiada se refresca en 30 días.
      "Cache-Control": "public, max-age=2592000",
    },
  });
}
