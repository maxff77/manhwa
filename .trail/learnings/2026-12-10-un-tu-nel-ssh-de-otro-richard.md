---
title: Un túnel SSH de otro proyecto en el mismo puerto deja la app entera en 500
author: Richard
date: 2026-12-10
branch: design/theme-uber
cost: { minutes: 51, tokens: 9515180 }
id: l-211f5f18
scope: repo
status: active
src: agent
touches:
  - ".env"
  - src/lib/db.ts
  - playwright.config.ts
  - docs/agents/issue-tracker.md
  - docs/specs/offline-pwa.md
  - AGENTS.md
  - GLOSSARY.md
  - src/components/service-worker.tsx
---

## Decided
- La app respondía 500 en TODAS las rutas que tocan la base (home, Biblioteca, manifiesto del lector) con `database "manhwa" does not exist`. No era #34 ni ningún código de Descargas: el túnel SSH del proyecto lohari corre bajo pm2 (`lohari-db-tunnel`) y se adueña de 127.0.0.1:5433 y [::1]:5433, apuntando al Postgres del VPS, donde esta base no existe. Docker publica 5433 en `*:5433`, pero el bind específico del túnel gana sobre el comodín en loopback.
- Se entra por la IP de la LAN, que el túnel no cubre: `DATABASE_URL` en `.env` apunta a esa IP. Verificado: home, Biblioteca, la página del Capítulo y el manifiesto responden 200; el proxy sin sesión responde 401 JSON.
- Cambiar `.env` NO basta con un dev server ya abierto: Next recarga el env, pero el singleton de Prisma vive en `globalThis` y conserva el pool viejo. Hubo que parar el dev server y arrancar otro.

## Tried and ruled out
- Crear `manhwa_test` otra vez: ya existía en el contenedor; el error venía del servidor remoto del túnel, no del local.
- `touch src/lib/db.ts` para forzar recompilación: el singleton sobrevive, el 500 seguía idéntico.
- Conectar a la IP del contenedor (172.26.0.2:5432) desde el host: timeout; en macOS Docker no enruta esa red.

## Watch out
- La IP de la LAN es DHCP: si cambia, hay que cambiar la línea de `.env` o mover el túnel de lohari a otro puerto. Es el arreglo frágil; el durable es que cada proyecto use su propio puerto local.
- El arnés de Playwright usa `localhost:5433` por defecto y falla igual mientras el túnel esté arriba: se pasa `TEST_DATABASE_URL` con la IP alcanzable.
- Los 8 tests de navegador de #34 pasan sobre el build (descargar, leer sin conexión, uso y borrado con confirmación, purga al cerrar sesión, y los cuatro del proxy). El fallo era de entorno, no del feature.

In the code: `.env` línea 7 (no versionado), `playwright.config.ts:5`, `src/lib/db.ts:17` (singleton en globalThis). Túnel: pm2 `lohari-db-tunnel`, script `lohari/scripts/db-tunnel.sh`, `-L ${DB_TUNNEL_PORT:-5433}:127.0.0.1:5432`.
