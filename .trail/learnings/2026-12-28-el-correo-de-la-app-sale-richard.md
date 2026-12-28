---
title: El correo de la app sale desde el dominio principal y no desde un subdominio
author: Richard
date: 2026-12-28
branch: main
cost: { minutes: 3, tokens: 750140 }
id: l-2341f457
scope: repo
status: active
src: agent
touches:
  - deploy/README.md
  - docs/specs/auth.md
---

## Decided
Por elección del usuario, los correos de verificación y contraseña salen desde el dominio principal. Sustituye para producción lo que piden el ticket #100 y la spec de cuentas (un subdominio).
## Tried and ruled out
Dar de alta un subdominio aparte para enviar: el usuario prefiere dejar el dominio principal.
## Watch out
La reputación de envío queda ligada al dominio principal.
In the code: deploy/README.md, EMAIL_FROM=noreply@sukis.net; docs/specs/auth.md aún dice send.<dominio>.
