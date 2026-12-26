/** Capítulos por tramo en la página de la Serie. */
export const TRAMO = 50;
/** Un tramo más nuevo con menos Capítulos que estos se une al siguiente: abrir la Serie enseñaría dos casillas. */
const MIN = 10;

/**
 * Reparte los Capítulos por número en tramos de 50 (1–50, 51–100…), del más
 * nuevo al más viejo. Por número y no por posición: así «el 60» siempre está en
 * 51–100, aunque falten Capítulos o haya decimales. Hasta 50 Capítulos no hay
 * nada que repartir y sale un solo tramo.
 */
export function tramosOf<T extends { number: number }>(chapters: T[]): { label: string; chapters: T[] }[] {
  const sorted = [...chapters].sort((a, b) => b.number - a.number);
  const groups: T[][] = [];
  if (sorted.length <= TRAMO) groups.push(sorted);
  else {
    let last: number | undefined;
    for (const chapter of sorted) {
      const key = Math.max(0, Math.floor((chapter.number - 1) / TRAMO));
      if (key === last) groups.at(-1)!.push(chapter);
      else groups.push([chapter]);
      last = key;
    }
    if (groups.length > 1 && groups[0].length < MIN) groups.splice(0, 2, [...groups[0], ...groups[1]]);
  }
  return groups.map((group) => {
    const [max, min] = [group[0], group.at(-1)].map((chapter) => Math.floor(chapter?.number ?? 0));
    return { label: max === min ? `${max}` : `${max}–${min}`, chapters: group };
  });
}
