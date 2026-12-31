---
title: El aviso global de la Cola se oculta donde está la barra de selección
author: Richard
date: 2026-12-31
branch: worktree-agent-a60d77387747241e1
cost: { minutes: 30, tokens: 310882 }
id: l-406120e5
scope: repo
status: active
src: agent
touches:
  - src/components/queue-notice.tsx
  - src/components/chapter-selection.tsx
---

## Decided
- #109: el aviso global y la barra de selección son fijos abajo, así que el aviso se oculta por CSS cuando existe la barra (data-testid=descarga-barra). Si la Cola es de otras Series y se está seleccionando, la barra pinta QueueProgress con «Cancelar descarga», porque si no el avance y Cancelar desaparecían.
- El avance usa aria-live en un párrafo, no role=status, porque el aviso está en todas las pantallas y algunas (Catálogo) ya tienen su propio status que las pruebas buscan sin nombre.
- La barra de ProgressBar de HeroUI anima el ancho: se deja el relleno al 100% y se escala con transform.
