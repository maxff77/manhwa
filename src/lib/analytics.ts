/**
 * Umami (#116). Se lee en cada petición, no al construir: la imagen es la misma con y sin él.
 * Sin las dos variables, o con una dirección mal escrita, no hay estadísticas.
 */
export function umamiConfig() {
  const { UMAMI_SCRIPT_URL: src, UMAMI_WEBSITE_ID: websiteId } = process.env;
  if (!src || !websiteId || !URL.canParse(src)) return null;
  const { protocol, origin } = new URL(src);
  // «localhost:3000/script.js» se deja leer como URL, con «localhost:» de protocolo.
  if (protocol !== "http:" && protocol !== "https:") return null;
  return { src, websiteId, origin };
}
