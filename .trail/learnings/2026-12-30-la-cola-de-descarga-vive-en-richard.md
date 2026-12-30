---
title: La Cola de descarga vive en la app y la Selección y la lista leen un estado común
author: Richard
date: 2026-12-30
branch: worktree-agent-a7da946851a36ad13
cost: { minutes: 28, tokens: 677471 }
id: l-c021e469
scope: repo
status: active
src: agent
touches:
  - src/lib/download-queue.ts
  - src/lib/downloads.ts
  - src/components/chapter-selection.tsx
  - src/components/preload.tsx
---

## Decided
- #107: la Cola vive en el módulo src/lib/download-queue.ts, no en la página de la Serie, porque al navegar el componente se desmontaba y se perdían el avance y Cancelar. Los avisos los registra Preload, que está en todas las pantallas.
- useDownloads relee IndexedDB tras cada putDownload y deleteDownload: toda escritura nueva del estado tiene que pasar por esas dos funciones o la interfaz no se entera.
- addDownloads se resuelve también al cancelar, mientras el Capítulo en curso sigue bajando. Lo que se haga al resolver debe comprobar que el Usuario no haya empezado otra cosa; si no, borraba una selección nueva.

## Watch out
- cancelDownloads vacía la Cola entera, con Capítulos de todas las Series.
- El estado común y la Cola son por pestaña.

In the code: src/lib/download-queue.ts (addDownloads, cancelDownloads, useDownloadQueue), src/lib/downloads.ts (useDownloads), src/components/chapter-selection.tsx (run).
