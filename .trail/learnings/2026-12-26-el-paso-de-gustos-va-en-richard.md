---
title: "El paso de gustos va en la dirección a la que vuelve el registro, no solo en el inicio"
author: Richard
date: 2026-12-26
branch: main
cost: { minutes: 1, tokens: 118767 }
id: l-8e523e6d
scope: repo
status: active
src: agent
touches:
  - src/components/auth-form.tsx
  - src/app/gustos/page.tsx
  - src/lib/tastes.ts
  - tests/support/auth.ts
---

## Decided
- El Usuario nuevo pasa por /gustos venga de donde venga, porque si solo redirige el inicio, quien se registra desde otra página no ve el paso. El registro por email manda /gustos?next=… como dirección de vuelta y Google o Discord usan la dirección para usuarios nuevos.
- Las Series elegidas como gusto no se proponen, porque el Usuario ya las conoce.
- A quien ya existía se le marca el paso como respondido en la migración, porque el ticket pide no forzarlo.

## Tried and ruled out
- Redirigir solo desde el inicio: falló en las pruebas con ?next=/catalogo, porque el Usuario acababa en el catálogo sin ver el paso.

## Watch out
- Una prueba que registra un Usuario a mano y luego abre el inicio cae en /gustos, porque el paso está pendiente; hay que marcarlo como respondido.
- La dirección de vuelta se valida como ruta del propio sitio porque llega de la URL, incluido el caso /..//otro-sitio.

In the code: `throughTastes` en `src/components/auth-form.tsx`, `localPath` en `src/app/gustos/page.tsx`, `src/lib/tastes.ts`, `skipTastes` en `tests/support/auth.ts`.
