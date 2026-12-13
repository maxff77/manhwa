---
title: "La base de datos local va en 127.0.0.1:5434 y el login acepta la LAN por rango, para que el DHCP no rompa nada"
author: Richard
date: 2026-12-12
branch: design/theme-uber
cost: { minutes: 48, tokens: 0 }
id: l-0d0840a1
scope: repo
status: active
src: agent
touches:
  - src/lib/auth.ts
  - tests/auth-cookies.spec.ts
  - docker-compose.yml
  - playwright.config.ts
  - playwright.ingest.config.ts
  - ".env.example"
  - tests/offline-reload-probe.tmp.spec.ts
  - playwright.offline-reload.tmp.config.ts
  - src/app/sw.ts
  - src/components/reader.tsx
---

## Decided
- El "A server error occurred" al recargar sin internet era la base inalcanzable, no Descargas ni el service worker: DATABASE_URL en .env apuntaba a una IP de la LAN que el DHCP ya habia cambiado, y toda ruta que toca la base daba 500. El login tambien daba 500 desde cualquier Origin, asi que ese fallo tapaba el del Origin.
- El arreglo duradero es sacar la base del puerto 5433, que el tunel SSH de lohari ocupa en loopback: Docker publica 127.0.0.1:5434 y DATABASE_URL usa localhost:5434. Ya no depende de ninguna IP. Verificado: la base del contenedor responde con sus datos y la app sirve el Capitulo con 200.
- trustedOrigins suma 192.168.*.* y 10.*.*.* con cualquier puerto, para iniciar sesion desde el celular aunque la IP cambie. Verificado con matchesOriginPattern de Better Auth: acepta 192.168.0.122:3002 y 10.0.0.5:3000; rechaza 192.168.evil.com, evil.example y 172.16.x.x. En el build real, login desde origen LAN da 401 (llega a la logica de login) y desde evil.example da 403 INVALID_ORIGIN.
- Con el build en 3002 y la base arreglada, la sonda de Playwright (descargar Capitulo, apagar la red, recargar) paso: sin error de servidor y con imagenes desde Cache Storage.
- Con un Capitulo descargado, las imagenes no cargaban en next dev: el service worker solo se registra en produccion y sin el, la ruta /api/offline/pages/<id> es el proxy real, que falla si la Fuente cae (502) o no hay red. Medido con una sonda: el proxy bloqueado dejaba 0 imagenes en 3001 (dev) y 6 en 3002 (build).
- El lector ahora usa PageImg: si la URL es del proxy y el SW no controla la pagina, hace cache.match en Cache Storage y pinta un blob. Con SW activo sigue igual (el SW sirve la ruta). Si la copia no esta, cae a la URL del proxy.
- Los 502 de tu log fueron un fallo pasajero de la Fuente (pages-sync-failed UPSTREAM); el proxy respondio 200 en las 53 paginas despues, secuencial y en paralelo.
- El commit a4f217b dejo HEAD sin compilar: reader.tsx usaba reconcileDownload y el estado desactualizado, que solo existian en cambios sin commit de downloads.ts, sw.ts y downloads-section.tsx. Medido con tsc en un worktree limpio de HEAD: 3 errores. Con esos archivos copiados, tsc sale en 0.
- Los rangos LAN de trustedOrigins se cierran si BETTER_AUTH_URL empieza con https. Hay un test de comportamiento: acepta 192.168.0.122 y 10.0.0.5, rechaza evil.example y 192.168.evil.com con 403.

## Tried and ruled out
- Usar el nombre .local del Mac en vez de la IP: resuelve tambien a 127.0.0.1, donde esta el tunel de lohari, y ahi la base manhwa no existe.
- Dejar 5433 y solo cambiar la IP en .env: vuelve a romperse en cuanto el DHCP la cambie.
- Culpar al proxy o a la Fuente como causa: el sintoma se reproduce con el proxy bloqueado, asi que el fallo era no leer la copia local sin SW.
- Dejarlo como "prueba Descargas solo en el build": ocultaba el fallo en dev y en la primera carga antes de que el SW tome el control.
- Dar por bueno un verde de Playwright: corre sobre la carpeta de trabajo, no sobre HEAD, asi que no prueba que lo commiteado compile.

## Watch out
- La descarga de 78 Paginas en el build tardo mas de 60 s en una corrida y 31 s en otra: la sonda necesita timeout holgado en el boton Descargado.
- Cambiar DATABASE_URL exige reiniciar el servidor: el singleton de Prisma conserva el pool viejo.
- Quien tenga el contenedor creado con el puerto viejo debe correr docker compose up -d --wait db para recrearlo; el volumen con los datos se conserva.
- El rango 192.168.*.* y 10.*.*.* confia en cualquier equipo de la LAN: aceptable para desarrollo, no para produccion; ahi manda BETTER_AUTH_URL.

In the code: docker-compose.yml (127.0.0.1:5434:5432), .env (no versionado), .env.example, playwright.config.ts, playwright.ingest.config.ts, src/lib/auth.ts:83 (trustedOrigins), tests/auth-cookies.spec.ts:36.
- El test nuevo corre con serviceWorkers block y el proxy forzado a 502. Roja con reader.tsx de HEAD (timeout esperando una imagen), verde con el fix.
- /api/image-errors respondio 400 en cada imagen fallida en el log del usuario: no se investigo, puede ser otro bug.
- La suite corre sobre el build: tras tocar reader.tsx hay que correr npm run build:test.

In the code: src/components/reader.tsx (PageImg, PAGES_CACHE), tests/downloads.spec.ts (describe sin service worker).
- En un worktree limpio falta src/generated/prisma (ignorado por git): sin copiarlo, tsc da errores de any implicito que no son del codigo.
- Antes de commitear un cambio parcial, listar con git status los archivos que ese cambio importa.

In the code: src/lib/downloads.ts, src/app/sw.ts, src/components/downloads-section.tsx, src/lib/auth.ts, tests/auth-cookies.spec.ts.
