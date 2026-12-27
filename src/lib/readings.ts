/**
 * Lecturas (#92). El dispositivo cuenta cada Capítulo una vez por día UTC; solo
 * se guardan los del día en curso. Sin conexión no se cuenta ni se encola.
 * ponytail: nada frena a quien borre la marca o llame a la ruta a mano; hay que
 * resolverlo antes de cualquier ranking público.
 */
const KEY = "suki:lecturas";

export function countReading(chapterId: string) {
  if (!navigator.onLine) return;
  const day = new Date().toISOString().slice(0, 10);
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as { day: string; ids: string[] } | null;
    const ids = saved?.day === day ? saved.ids : [];
    if (ids.includes(chapterId)) return;
    localStorage.setItem(KEY, JSON.stringify({ day, ids: [...ids, chapterId] }));
  } catch {
    // Sin almacenamiento no hay con qué no repetir: se cuenta igual.
  }
  void fetch(`/api/chapters/${chapterId}/readings`, { method: "POST", keepalive: true }).catch(() => {});
}
