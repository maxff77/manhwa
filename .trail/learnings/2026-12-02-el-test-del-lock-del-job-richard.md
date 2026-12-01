---
title: "El test del lock del job falla por suspensión del Mac, no por el código"
author: Richard
date: 2026-12-02
branch: design/theme-uber
cost: { minutes: 162, tokens: 28983034 }
id: l-a839bf1d
scope: repo
status: active
src: agent
touches:
  - ".reticle/flows/manhwa-927de0d9/drive-a-withdrawn-serie-is-not-offered-by-the-catalog.json"
  - ".reticle/intent/drive-a-withdrawn-serie-is-not-offered-b/intent.json"
  - ".reticle/intent/index.json"
  - ".reticle/intent/unsorted/intent.json"
  - prisma/migrations/20261202000000_series_soft_delete/migration.sql
  - prisma/schema.prisma
  - src/app/api/series/route.ts
  - src/app/biblioteca/page.tsx
  - src/app/page.tsx
  - "src/app/series/[slug]/page.tsx"
---

## Decided
- El fallo de `job-lock.spec.ts` (timeout de 60 s) es ambiental: macOS suspende el proceso durante el `setTimeout` de 12 s y el reloj de pared salta minutos. La sonda directa fuera de Playwright midió «slept 30000» a los 1 050 615 ms desde el arranque: el temporizador de 30 s tardó ~17 minutos de reloj real porque el sistema durmió en medio.
- El advisory lock SÍ sobrevive: la misma sonda reportó `held 1` después de cada espera, incluso tras la suspensión. La decisión de `createJobClient` (una conexión, `idleTimeoutMillis: 0`) sigue siendo correcta.
- No se toca el test ni el cliente de jobs. Reejecutar con el Mac despierto (`caffeinate -i npm run test:ingest`) es la forma de obtener un veredicto limpio.

## Tried and ruled out
- Sospechar de `tests/progress.spec.ts`: descartado leyendo la config. `playwright.ingest.config.ts` usa `testDir: "./tests/ingest"`, así que la suite de ingesta nunca carga ese archivo; ningún import lo referencia.
- Sospechar de contención de locks o de timeouts de Postgres: descartado con datos. `pg_locks` sin filas advisory tras el fallo, y `statement_timeout`, `idle_in_transaction_session_timeout` y `tcp_keepalives_idle` todos en 0.
- Subir el timeout del test: no arregla nada; el problema no es cuánto espera el test sino que el reloj de pared deja de avanzar mientras el sistema duerme.

## Watch out
- Un `Test timeout of 60000ms exceeded` en un test que solo duerme 12 s señala suspensión del equipo, no un bug. Comprobar `pmset -g log | grep -E 'Sleep|Wake'` y el load average antes de tocar código.
- Este Mac acumulaba 4555 sleep/wakes desde el arranque y load average 20; los tests con esperas reales son los primeros en caer.
- Los fallos previos de `npm run test:ingest` en esta sesión fueron del mismo test, no de la migración de identidad: los 5 tests de `migrate-identity.spec.ts` pasaron en todas las corridas.

In the code:
- tests/ingest/job-lock.spec.ts: `test.setTimeout(60_000)` + espera de 12 s.
- src/lib/db.ts: `createJobClient` con `max: 1, idleTimeoutMillis: 0`.
- playwright.ingest.config.ts: `testDir: "./tests/ingest"`.
- Diagnóstico: `pmset -g log | grep -E 'Sleep|Wake'`, `docker compose exec -T db psql -U manhwa -d manhwa_test -c "SELECT ... FROM pg_locks WHERE locktype = 'advisory'"`.
