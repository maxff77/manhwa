---
title: "Reportar un Comentario vuelve a mirar su estado con la fila bloqueada, para no dejar Reportes abiertos sobre lo eliminado"
author: Richard
date: 2026-12-22
branch: design/theme-uber
cost: { minutes: 20, tokens: 2563752 }
id: l-ef6cf3ea
scope: repo
status: active
src: agent
touches:
  - tests/reports.spec.ts
  - src/lib/comments.ts
  - tests/progress-offline.spec.ts
---

## Decided
- #79: la visibilidad se comprueba antes de la transacción y el estado del Comentario se relee dentro con FOR SHARE. Así una eliminación a la vez espera o ya se ve.
- La longitud de la nota la decide el servidor (puntos de código); el campo no lleva maxLength, que cuenta UTF-16 y cortaba emojis antes de tiempo.

## Tried and ruled out
- Solo el cerrojo por cuenta: no frena la eliminación del autor; una prueba reprodujo un 201 sobre un Comentario que se estaba eliminando.

## Watch out
- La relectura mira solo el Comentario reportado, no sus ancestros: ocultar un ancestro a la vez (#80) puede dejar un Reporte abierto en una rama oculta.
- La prueba del 401 sin conexión (progress-offline) falló en una suite completa y en una corrida sola; después pasó tres veces seguidas, y también en el commit anterior.
- Para correr la suite en otra copia del repo hace falta COMPOSE_PROJECT_NAME=manhwa, o choca con el puerto de la base.

In the code: src/lib/comments.ts (reportComment), src/components/report-dialog.tsx, tests/reports.spec.ts, tests/progress-offline.spec.ts.
