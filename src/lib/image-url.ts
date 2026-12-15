/**
 * URLs propias de las imágenes de lectura online (#60). La URL de origen vive en
 * la base de datos; la propia se calcula al responder, así que si la Fuente
 * cambia de CDN solo cambia el proxy, no los datos.
 */
export const pageUrl = (pageId: string) => `/api/pages/${encodeURIComponent(pageId)}`;

export const coverUrl = (slug: string) => `/api/covers/${encodeURIComponent(slug)}`;
