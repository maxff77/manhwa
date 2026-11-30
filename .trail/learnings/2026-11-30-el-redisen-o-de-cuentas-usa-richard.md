---
title: El rediseño de cuentas usa pantalla partida con portadas y Ajustes suma resumen de cuenta y lista de sesiones
author: Richard
date: 2026-11-30
branch: design/theme-uber
cost: { minutes: 25, tokens: 509073 }
id: l-81cdf463
scope: repo
status: active
src: agent
touches:
  - DESIGN.md
  - src/components/account-settings.tsx
  - src/components/auth-form.tsx
  - tests/auth-ui.spec.ts
  - tests/account-ui.spec.ts
  - tests/account-settings-ui.spec.ts
  - tests/oauth-ui.spec.ts
  - src/components/auth-parts.tsx
  - src/components/recover-form.tsx
  - src/components/reset-form.tsx
---

## Decided
Decidido por el usuario el 2026-11-30, en el shape del rediseño de las pantallas de cuenta y de Ajustes:
- Ajustes suma un resumen de la cuenta (@usuario, email y métodos de acceso: contraseña, Google, Discord) y una lista de sesiones por dispositivo, con un botón para cerrar cada una.
- En escritorio, Entrar y Crear cuenta usan pantalla partida: un mosaico de portadas reales del Catálogo a la izquierda y el formulario a la derecha. En móvil no hay mosaico ni se descarga ninguna portada.
- Se pueden cambiar textos y orden («Username» pasa a «Nombre de usuario», Google y Discord van arriba con logo, se quita «Mínimo 8 caracteres» en Entrar). Los tests e2e que buscan esos textos se actualizan en el mismo cambio.
- El mosaico de portadas de Entrar/Crear cuenta usa `<picture><source media srcSet>` para no descargar portadas en móvil. El valor de srcSet escapa espacios (%20) y comas (%2C).
- El layout de las pantallas de cuenta lleva `force-dynamic`, igual que la home.

## Tried and ruled out
- Cambiar la contraseña dentro de Ajustes (actual + nueva): no elegido. La contraseña sigue cambiándose por enlace de email.
- Vincular o desvincular Google y Discord desde Ajustes: no elegido. Es lo más caro y toca el flujo OAuth, que ya dio problemas.
- Una columna centrada sin imágenes para Entrar y Crear cuenta: descartada a favor de la pantalla partida, porque en DESIGN.md el color lo ponen las portadas.
- Comprobar las portadas rotas con `naturalWidth === 0`: no detecta este fallo, porque el `<img>` cae al píxel transparente de 1 px y parece cargado. Hay que mirar si `currentSrc` empieza por `data:`.

## Watch out
- La app no tiene ningún control de «Cerrar sesión» en este dispositivo. Hoy la única salida es «Cerrar todas las sesiones».
- Sin verificar: si el reset de contraseña sirve a una cuenta que solo entra con Google o Discord.

In the code: src/components/account-settings.tsx, src/components/auth-form.tsx, src/app/(auth)/layout.tsx. Tests que buscan los textos: tests/auth-ui.spec.ts, tests/account-ui.spec.ts, tests/account-settings-ui.spec.ts, tests/oauth-ui.spec.ts. Sesiones: authClient.listSessions / revokeSession (modelo Session con userAgent y updatedAt).
- 101 de 883 `coverSourceUrl` (medido el 2026-11-30) llevan espacios, por ejemplo «covers/1639/criado drag-lg.webp». En `src` el navegador los codifica solo; en `srcset` un espacio separa la URL de su descriptor y la fuente se descarta sin error.
- Si la barra de una pantalla deja de llamar a `getSession()` (prop `account={false}`), Next la prerenderiza como estática: falla `useSearchParams` sin Suspense y el build hornea las portadas de su propia base.

In the code: src/app/(auth)/layout.tsx (srcSet con replaceAll, export const dynamic), src/components/site-header.tsx (props account y wide).
