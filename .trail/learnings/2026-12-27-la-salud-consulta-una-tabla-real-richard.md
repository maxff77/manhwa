---
title: La salud consulta una tabla real y la imagen de producción se comprueba arrancándola sin rastrear Olympus
author: Richard
date: 2026-12-27
branch: main
cost: { minutes: 34, tokens: 1645176 }
id: l-008519ad
scope: repo
status: active
src: agent
touches:
  - ".dockerignore"
  - ".github/workflows/check.yml"
  - Dockerfile
  - scripts/check-image.sh
  - src/app/api/health/route.ts
  - tests/health.spec.ts
  - tests/support/db.ts
  - src/lib/db.ts
---

## Decided
#95: la salud lee una tabla real, no SELECT 1, porque una base sin migraciones no está sana. La imagen de producción conserva las devDependencies porque la configuración de Next, los trabajos y las migraciones las usan al ejecutar. Lo que entra en la imagen es una lista de permitidos, para que un archivo local nuevo no se cuele. En la comprobación, el Catálogo corre con la Fuente falsa porque CI no debe rastrear Olympus.
#95: la comprobación de salud pone su propio límite de 3 segundos a la consulta. El cliente de la base no tiene tiempo máximo, así que con la base colgada la ruta no respondía 503. La comprobación de la imagen ahora prueba los dos casos: base pausada y base parada.

## Tried and ruled out
No se probó el Catálogo contra Olympus desde la imagen.
Probar solo con la base parada: pasaba y no veía el fallo, porque ahí la conexión da error enseguida.

## Watch out
Un archivo nuevo que la app necesite en la raíz hay que añadirlo a la lista de permitidos o faltará en la imagen. La construcción usa valores de relleno para base y cuentas; la comprobación busca que no queden en el resultado. Una vez la suite de navegador falló con un interbloqueo al vaciar las tablas entre pruebas y la repetición pasó entera; la causa no se investigó.

In the code:
- src/app/api/health/route.ts (GET /api/health, 200 o 503)
- Dockerfile, .dockerignore
- scripts/check-image.sh (job image en .github/workflows/check.yml)
- tests/support/db.ts (TRUNCATE, código 40P01)
Para simular una base que no contesta hay que pausar el contenedor, no pararlo. El resto de rutas sigue sin límite de tiempo.

- src/app/api/health/route.ts (Promise.race, 3000 ms)
- scripts/check-image.sh (docker pause / unpause antes de docker stop)
- src/lib/db.ts (PrismaPg sin timeouts)
