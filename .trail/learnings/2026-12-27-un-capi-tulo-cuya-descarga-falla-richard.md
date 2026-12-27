---
title: "Un Capítulo cuya descarga falla queda en Error aunque no haya lista de Páginas, y una copia ya descargada no se toca"
author: Richard
date: 2026-12-27
branch: main
cost: { minutes: 34, tokens: 2171114 }
id: l-d6acf901
scope: repo
status: active
replaces: l-4a7a1a0c
src: agent
touches:
  - src/lib/downloads.ts
  - src/lib/download-queue.ts
  - tests/series-download.spec.ts
  - tests/install-invite.spec.ts
---

## Decided
- Todo fallo sin resultado deja el Capítulo en Error, para que se pueda Reintentar (#55), tanto en la cola de la Serie como en la cola retomada al recargar. Si no se llegó a tener la lista de Páginas, el registro no tiene Páginas.
- Una copia lista o desactualizada no se toca, y si no se puede leer lo guardado no se escribe nada: un fallo no debe pisar lo ya descargado.

## Watch out
- Los tests de Playwright corren sobre el build: tras cambiar código de la app hay que reconstruir.
- El test de la invitación al descargar falla a veces también sin estos cambios (1 de 2 en una copia sin ellos).

In the code: markFailed en src/lib/downloads.ts, src/lib/download-queue.ts, tests/series-download.spec.ts, tests/install-invite.spec.ts.
