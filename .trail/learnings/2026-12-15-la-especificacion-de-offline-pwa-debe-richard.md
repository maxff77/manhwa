---
title: "La especificacion de Offline/PWA debe decir en que ruta vale cada regla de la cola de descarga, y el glosario no debe prometer mas que el codigo"
author: Richard
date: 2026-12-15
branch: design/theme-uber
cost: { minutes: 5, tokens: 850101 }
id: l-ee077ea4
scope: repo
status: active
src: agent
touches:
  - GLOSSARY.md
  - docs/specs/offline-pwa.md
  - src/components/chapter-selection.tsx
  - src/lib/download-queue.ts
  - src/components/preload.tsx
  - docs/agents/issue-tracker.md
---

## Decided
- En #58 la spec de Offline/PWA se escribio contra el codigo real y no solo contra los learnings de #55 a #57. La revision de Spec encontro que varias frases eran mas amplias que el codigo y se acotaron.
- Solo las Descargas manuales listas quedan inactivas y fuera del contador. Una Precarga automatica lista sigue seleccionable y cuenta, y pasa a manual al descargarse.
- La regla de conservar la entrada ante 5xx, 408 o 429 vale solo al retomar la cola guardada. Desde la Serie, cualquier respuesta no OK cuenta como fallo.
- La Precarga automatica comprueba la cola manual pendiente una sola vez, al abrir la app.
- En fuera de alcance se uso «Borrar varios Capitulos a la vez» y no «Seleccion multiple», porque el glosario lista multiseleccion en _Avoid_ de Seleccion.

## Tried and ruled out
- Dejar `lote` en el _Avoid_ de Seleccion y de Cola de descarga: apuntaba a dos conceptos distintos, se quito de ambas.
- Anadir a la spec las historias 3 y 26 de #50: no son criterio de #58, quedaron fuera.

## Watch out
- GLOSSARY.md dice que un fallo deja en error solo a ese Capitulo, pero si falla la peticion del manifiesto no se crea registro y no hay Error ni Reintentar. Solo se corrigio en la spec.
- Sin comprobar en codigo: que sin sesion no aparece Seleccionar, que el menu del Capitulo no tiene Descargar y que la revalidacion a desactualizado ocurre solo en el lector.
- Glosario y spec repiten reglas (por numero de Capitulo, comportamiento de la cola): si cambia una, hay que tocar la otra.

In the code: GLOSSARY.md (Seleccion, Cola de descarga), docs/specs/offline-pwa.md (UI y cola, Cuota y evicción, Revalidacion), src/components/chapter-selection.tsx, src/lib/download-queue.ts (resumeDownloadQueue), src/components/preload.tsx.
