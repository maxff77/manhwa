---
title: El login social cruza documentos y el replay de Reticle no puede seguirlo
author: Richard
date: 2026-11-29
branch: design/theme-uber
cost: { minutes: 156, tokens: 58981628 }
id: l-69482704
scope: repo
status: active
src: agent
touches:
  - src/components/auth-form.tsx
  - tests/oauth-ui.spec.ts
---

## Decided
- `account_not_linked` es la regla de seguridad funcionando: Better Auth exige email local verificado antes de vincular OAuth (`requireLocalEmailVerified`, default true).
- La salida es verificar el email local. El Alert del error lleva un botón que pide el enlace para el email escrito en el formulario.
- Un click que navega a otro origen (OAuth authorize) no lo gradúa `reticle_verify`: el runner solo sigue documentos para pasos `navigate`, no para clicks. Reportar como not proved, nunca como passing.

## Tried and ruled out
- `disableRedirect + window.location.assign`: sigue siendo recarga completa, replay pierde la sesión igual.
- Marcar proveedores confiables o `requireLocalEmailVerified: false`: permite capturar identidad de OAuth con email preregistrado.
- Leer email desde evento del formulario: el botón vive fuera del `<form>`, se lee por `input[name="email"]`.

## Watch out
- Con `EMAIL_SENDER=fake` el enlace va a memoria; leerlo por `GET /api/test/emails`.
- Botón de acción en Alert HeroUI va duplicado: dentro de `Alert.Content` con `sm:hidden` y hermano con `hidden sm:block`.

In the code:
- src/components/auth-form.tsx: `errorCode` guarda el código; `resendVerification()` llama a `authClient.sendVerificationEmail`.
- tests/oauth-ui.spec.ts: test «un email local sin verificar ofrece reenviar el enlace y lo envía».
