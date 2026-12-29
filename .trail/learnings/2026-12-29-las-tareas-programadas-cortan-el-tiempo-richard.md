---
title: Las tareas programadas cortan el tiempo dentro del contenedor y esperan a que termine una publicación
author: Richard
date: 2026-12-29
branch: main
cost: { minutes: 45, tokens: 1876443 }
id: l-03e6d317
scope: repo
status: active
src: agent
touches:
  - scripts/check-publish.sh
---

## Decided
#101: Alertas y Catálogo tienen cada una su unidad, porque necesitan límites de tiempo distintos (10 minutos y 6 horas). El límite corre dentro del contenedor. Antes de arrancar esperan el cerrojo de publicación, para no correr código nuevo con el esquema sin migrar.
## Tried and ruled out
Una sola unidad plantilla con límite común: una pasada de Alertas colgada las habría frenado seis horas. Cortar solo desde systemd: puede matar el cliente y dejar el contenedor corriendo con el cerrojo de la base (es una inferencia, no se reprodujo).
## Watch out
Las Alertas terminan bien aunque fallen Series, así que un bloqueo de la Fuente no deja la unidad en rojo. No está instalado ni probado en el servidor real.
In the code:
- deploy/suki-alerts.service, deploy/suki-catalog.service (ExecStartPre flock .lock, timeout)
- scripts/check-publish.sh (ensaya la orden de las Alertas)
