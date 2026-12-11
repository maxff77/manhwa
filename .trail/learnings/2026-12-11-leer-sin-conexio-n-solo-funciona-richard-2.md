---
title: "Leer sin conexión solo funciona en el build de producción, y el login ya acepta cualquier puerto de localhost"
author: Richard
date: 2026-12-11
branch: design/theme-uber
cost: { minutes: 1, tokens: 0 }
id: l-a0394825
scope: repo
status: active
replaces: l-efd2a9cd
src: agent
touches:
  - tests/downloads.spec.ts
  - src/components/service-worker.tsx
  - src/lib/auth.ts
  - tests/auth-cookies.spec.ts
---

## Decided
- El síntoma «descargué Capítulos y sin red me da puro error» NO era un bug del código de Descargas (#34). Verificado: los 7 tests de `tests/downloads.spec.ts` pasan sobre el build, y un arnés desechable contra datos reales (olympus, `los-gemelos-baek` cap. 1, 78 Páginas) descargó las 78 a Cache Storage, apagó la red con `context.setOffline(true)`, recargó y leyó el Capítulo con imágenes y sin ningún placeholder de error.
- La causa es el entorno donde se prueba a mano: el registro del SW está acotado a producción (`process.env.NODE_ENV !== "production"` → return). En `next dev` Turbopack deja ese guard como `if ("TURBOPACK compile-time truthy", 1) return;` — medido en el chunk que sirve el dev server. Sin SW no hay Cache Storage servido ni `navigateFallback`, así que sin red todo falla. Para probar Descargas a mano hay que correr `npm run build && npm start`, nunca `next dev`.
- **El Origin ya no hay que moverlo (antes obligatorio, ahora arreglado):** `trustedOrigins: ["http://localhost:*", "http://127.0.0.1:*"]` en la config de Better Auth deja iniciar sesión desde cualquier puerto local, así que el build puede servirse en 3002 con `BETTER_AUTH_URL` intacto en 3001. Un origen ajeno sigue rechazado con 403 (medido). Antes había que apuntar `BETTER_AUTH_URL` al puerto del build y reiniciar el servidor, y restaurarlo al terminar: eso ya no hace falta.
- El puerto 3000 de esta máquina NO es de manhwa: lo tiene Qwen2API bajo launchd `dev.qwen.server` con `KeepAlive`, más un watchdog `dev.qwen.watchdog` que cada 60 s hace `launchctl kickstart -k` si `nc -z 127.0.0.1 3000` falla. Matar el proceso o descargar el job no basta: el watchdog lo devuelve en ~2 min. Probar en otro puerto (3002 estaba libre) en vez de pelear por el 3000.
- La IP de la LAN es DHCP y cambió durante la sesión (.113 → .108): `DATABASE_URL` en `.env` quedó apuntando a una IP muerta y el dev server colgó con 8 sockets SYN_SENT. Cambiar `.env` no basta: el singleton de Prisma vive en `globalThis` y conserva el pool viejo, así que hubo que parar el dev server y arrancar otro.

## Tried and ruled out
- Buscar el fallo en `reconcileDownload`, `fromLocal` o el `setCatchHandler` del SW: descartado midiendo. Todo el camino offline pasa con datos sintéticos y con datos reales.
- Matar el proceso de 3000 y arrancar manhwa ahí: el watchdog de Qwen2API lo relanzó (bun --watch) y mi `next start` murió. Hubo que descargar también `dev.qwen.watchdog`, y restaurar ambos jobs al final.
- Correr el arnés desechable con la config normal de Playwright: su `webServer` levanta OTRO servidor en 3100 con `DATABASE_URL=localhost:5433`, que el túnel SSH de lohari sigue ocupando → 500 `database "manhwa_test" does not exist`. El arnés de una app ya servida necesita config propia SIN `webServer` ni `globalSetup`.
- Poner esa config en /tmp: `Cannot find module '@playwright/test'`. La config tiene que vivir dentro del repo para resolver módulos.
- `getByLabel("Correo")` en el formulario de entrar: el label real es «Email*». Usar `getByRole("textbox", { name: "Email" })`.

## Watch out
- Un verde en `tests/downloads.spec.ts` no dice nada sobre lo que el Usuario ve a mano si lo prueba en `next dev`: son dos modos de ejecución distintos y solo uno registra el SW.
- El proxy de Descargas exige sesión (401 sin ella). Una cuenta creada a mano queda `emailVerified=false` y el sign-in responde 403 `EMAIL_NOT_VERIFIED`; en la base de desarrollo se verifica con `update users set "emailVerified"=true` (la tabla es `users`, no `user`).
- La base de desarrollo tiene 903 Series y 28378 Capítulos pero solo 1275 Páginas: casi ningún Capítulo tiene Páginas ingeridas. Para probar con datos reales hay que elegir uno que las tenga (`los-gemelos-baek` cap. 1 = 78).
- Pasar `TEST_DATABASE_URL` con la IP fija caduca con el lease DHCP: usar `$(ipconfig getifaddr en0)` en el comando.

In the code: `src/components/service-worker.tsx:20` (guard de producción), `src/lib/auth.ts:83` (`trustedOrigins`), `src/app/api/offline/pages/[pageId]/route.ts` (401 sin sesión), `tests/auth-cookies.spec.ts:36` (regresión del Origin, roja sin el fix). Puertos: 3000 Qwen2API (launchd + watchdog), 3001 `next dev`, 3002 build de producción. Comandos: `TEST_DATABASE_URL="postgresql://manhwa:manhwa@$(ipconfig getifaddr en0):5433/manhwa_test?schema=public" npx playwright test tests/downloads.spec.ts tests/auth-cookies.spec.ts` → 10 passed; arnés real → 1 passed (78 Páginas en caché, lectura sin red).
