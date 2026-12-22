---
title: "Reintentar no toca la selección del Usuario, la cuota llena no cuenta dos veces y quedan tres huecos conocidos en la cola de descarga"
author: Richard
date: 2026-12-15
branch: design/theme-uber
cost: { minutes: 15, tokens: 2600401 }
id: l-f2a38a05
scope: repo
status: active
src: agent
touches:
  - src/components/chapter-selection.tsx
  - src/components/downloads-section.tsx
  - tests/series-download.spec.ts
  - tests/support/images.ts
  - DESIGN.md
  - src/lib/downloads.ts
  - tests/support/descargar.ts
  - "src/app/series/[slug]/page.tsx"
---

## Decided
- Reintentar un Capítulo desde la Serie no sale del modo de selección ni borra la selección del Usuario, y conserva el origen (manual o automática) del registro. Descargas ya conservaba el origen.
- Un fallo por cuota llena avisa solo con su propio Toast y no suma al aviso final de fallidos, para no avisar dos veces por lo mismo.
- El aviso final termina en Inténtalo de nuevo, como pide DESIGN.md para los fallos.
- Los tres tests e2e del #55 (fallo en la cola, Reintentar en Serie y Descargas, Cancelar) se acordaron con el Usuario antes de escribirlos.

## Tried and ruled out
- Los refactors de estilo que sugirió la revisión (renombrar run, extraer el pipeline manifiesto, newDownload, downloadChapter que se repite entre Serie y Descargas, helpers para los tests de Reintentar) no se aplicaron: quedan fuera del ciclo rojo-verde.

## Watch out
- Si falla la petición del manifiesto no se crea registro: el Capítulo cuenta en el aviso final pero no muestra Error ni Reintentar en la Serie.
- Cancelar saca la barra al instante, pero el Capítulo en curso termina porque downloadChapter no tiene abort.
- Con la cuota llena la cola sigue intentando los demás Capítulos.
- El test de Cancelar depende de la ruta /lento/ del fixture de imágenes (1,5 s) y de un waitForTimeout de 2,5 s: puede ser sensible al tiempo.
- Falta la verificación visual con Reticle y el paso por impeccable que pide el ticket.

In the code: src/components/chapter-selection.tsx (run, retry, ChapterState), src/components/downloads-section.tsx (retry), tests/series-download.spec.ts, tests/support/images.ts.
