---
title: "Las recomendaciones personales puntúan por géneros y la destacada del día se elige entre un grupo cortado por puntuación, no por posición"
author: Richard
date: 2026-12-26
branch: main
cost: { minutes: 1, tokens: 97268 }
id: l-8e75b8f5
scope: repo
status: active
src: agent
touches:
  - src/lib/featured.ts
  - tests/recommendations.spec.ts
  - tests/collections.spec.ts
---

## Decided
- La destacada personal sale de las candidatas con puntuación igual o mayor que la décima, porque los empates se ordenan por actividad de otros Usuarios y un corte por posición metería o sacaría candidatas a media tarde.
- La suma de pesos se divide por la raíz del número de géneros, porque si no ganaría siempre la Serie que acumula más géneros.
- El motivo nombra una Serie solo si comparten dos géneros o más, porque un solo género (Acción) es demasiado común para atribuirlo a una lectura; en ese caso nombra el género. «Otros» no cuenta porque no dice nada de un gusto.
- Sin ninguna coincidencia de género se cae a lo general, porque si no el inicio quedaría sin destacada.

## Tried and ruled out
- Cortar el grupo de la destacada por posición: descartado al diseñar, sin medirlo, porque depende del orden de los empates.

## Watch out
- Las candidatas se puntúan en memoria en cada visita al inicio, porque con señales entran casi todas las Series con género; puede volverse lento.
- En la suite completa falló una vez la prueba del panel de Colecciones (aviso de nombre repetido) y sola pasó 3 de 3; la causa no se buscó.

In the code: `loadFeatured`, `loadSignals`, `reasonFor` y `PERSONAL_POOL` en `src/lib/featured.ts`; pruebas en `tests/recommendations.spec.ts`; la prueba intermitente está en `tests/collections.spec.ts`.
