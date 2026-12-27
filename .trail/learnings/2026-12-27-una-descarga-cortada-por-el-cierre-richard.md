---
title: "Una descarga cortada por el cierre de sesión no cuenta como fallida, y el contador de purgas se mira tras la última espera"
author: Richard
date: 2026-12-27
branch: main
cost: { minutes: 6, tokens: 222992 }
id: l-9443a615
scope: repo
status: active
src: agent
touches:
  - src/lib/downloads.ts
  - src/lib/download-queue.ts
  - tests/progress-offline.spec.ts
---

## Decided
- Una descarga cortada por la purga devuelve el registro tal como se pidió, sin estado de error, para que la pantalla no avise de un fallo que no hubo.
- La Precarga compara el contador de purgas después de su última espera, no antes. La anotación de la cola lo compara antes de cada escritura.
## Tried and ruled out
- Probar el freno con la prueba de cerrar sesión y contar registros: pasaba también sin el freno, así que no demostraba nada.
## Watch out
- Ninguna prueba reproduce estas carreras; salen de leer el código.
- Sigue sin cubrir, por lectura: la revalidación del lector puede volver a escribir un registro tras la purga.
- La prueba del 401 con sesión caducada falló una vez en la suite completa porque la página navegó durante un evaluate; pasó 5 de 5 sola y en la suite repetida.

In the code: src/lib/downloads.ts (downloadNow, preloadNext, reconcileDownload), src/lib/download-queue.ts (enqueueDownloads), tests/progress-offline.spec.ts.
