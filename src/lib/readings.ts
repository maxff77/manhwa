import { track } from "@/lib/track";

/**
 * Lecturas (#92). El dispositivo cuenta cada Capítulo una vez por día UTC; solo
 * se guardan los del día en curso. Sin conexión no se cuenta ni se encola.
 * ponytail: nada frena a quien borre la marca o llame a la ruta a mano; hay que
 * resolverlo antes de cualquier ranking público.
 * El Capítulo terminado (#117) usa la misma marca diaria.
 */

/** `true` la primera vez que se anota ese Capítulo bajo `key` en el día UTC. */
function firstToday(key: string, chapterId: string): boolean {
  const day = new Date().toISOString().slice(0, 10);
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null") as { day: string; ids: string[] } | null;
    const ids = saved?.day === day ? saved.ids : [];
    if (ids.includes(chapterId)) return false;
    localStorage.setItem(key, JSON.stringify({ day, ids: [...ids, chapterId] }));
  } catch {
    // Sin almacenamiento no hay con qué no repetir: se cuenta igual.
  }
  return true;
}

export function countReading(chapterId: string) {
  if (!navigator.onLine || !firstToday("suki:lecturas", chapterId)) return;
  track("capitulo-empezado");
  void fetch(`/api/chapters/${chapterId}/readings`, { method: "POST", keepalive: true }).catch(() => {});
}

/** Capítulo terminado (#117): con o sin cuenta, y sin conexión tampoco se cuenta. */
export function countFinished(chapterId: string) {
  if (navigator.onLine && firstToday("suki:terminados", chapterId)) track("capitulo-terminado");
}
