---
title: Verificar el lector con Reticle en desarrollo exige Chrome visible todo el recorrido; la pestaña headless no sirve sin sesión
author: Richard
date: 2026-12-01
branch: design/theme-uber
cost: { minutes: 18, tokens: 143177 }
id: l-99269d9d
scope: repo
status: active
src: agent
touches:
  - src/app/page.tsx
  - tests/progress.spec.ts
  - ".reticle/flows/manhwa-927de0d9/cuentas-login-verificado.json"
  - docs/specs/catalog.md
---

## Decided
- Para #43 (2026-12-01) la verificación Reticle de «terminar un Capítulo y ver el siguiente en la home» quedó en `unknown`: el paso «la tarjeta abre el lector del Capítulo siguiente» salió `yes`, el de llegar al final no se pudo juzgar. El comportamiento lo cubren los tests de Playwright de Progreso.
- La base de desarrollo no cambió con los intentos: con la pestaña congelada el lector no escribe Progreso ni marca Leído.
- Decidido por el usuario el 2026-12-01 (#43): si el Capítulo del Progreso está Leído, la tarjeta ofrece el primer Capítulo posterior de la Serie que no esté Leído. Marcar el ofrecido mueve la tarjeta al siguiente no Leído; con todos los posteriores Leídos la Serie está al día y sale del carrusel.
- Las 10 tarjetas se cuentan después de filtrar las Series al día, por eso es una sola consulta SQL con el LIMIT al final.

## Tried and ruled out
- `npx @reticlehq/server open <url>`: abre una pestaña visible, pero vuelve a quedar oculta en cuanto la terminal tapa Chrome (pasa al responder una pregunta en la terminal).
- Pedir al usuario Chrome y terminal lado a lado: la pestaña salió visible al recargar y volvió a ocultarse a mitad del scroll.
- `reticle_lease` (pestaña headless aislada): no lleva la sesión del usuario y la contraseña del usuario de prueba `reticle_login` está guardada como secreto redactado en el flujo de login.
- Registrar un usuario desechable en desarrollo: la base de desarrollo envía emails reales (EMAIL_SENDER=resend), así que registrarse manda correo de verdad.
- Regla literal del spec #38 («menor número mayor que el actual», sin mirar marcas): con el 3 marcado a mano la tarjeta seguía ofreciendo el 3, y una Serie leída entera no desaparecía. Contradecía las historias 9, 11 y 29.

## Watch out
- `reticle_session { action: "list" }` informa `hidden` según el último latido: recargar la pestaña lo refresca antes de decidir.
- Antes de un recorrido del lector, pedir que Chrome quede al frente y que nadie vuelva a la terminal hasta el veredicto, o tener a mano la contraseña de `reticle_login` para pasarla en `secrets` a una pestaña headless.

In the code:
- .reticle/flows/manhwa-927de0d9/cuentas-login-verificado.json: login de `reticle_login`, contraseña redactada.
- .env: EMAIL_SENDER=resend, BETTER_AUTH_URL http://localhost:3001.
- El Capítulo ofrecido abre sin el Progreso del servidor (es de otro Capítulo), pero el lector sí restaura una posición local del dispositivo si la hay.
- La búsqueda del siguiente no filtra por Fuente; asume una Fuente por Serie, igual que la ruta de marcas.

- src/app/page.tsx: `loadContinue` (LATERAL con NOT EXISTS sobre chapter_reads), `ContinueItem` (sin barra cuando `total` es null).
- tests/progress.spec.ts: «la tarjeta ofrece el primer Capítulo no Leído…», «las Series al día no ocupan los 10 lugares…».
- docs/specs/catalog.md: sección Continúa leyendo.
