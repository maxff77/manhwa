---
title: El correo de la app sale desde el dominio principal y no desde un subdominio
author: Richard
date: 2026-12-28
branch: main
cost: { minutes: 4, tokens: 832271 }
id: l-2341f457
scope: repo
status: active
src: agent
touches:
  - deploy/README.md
  - docs/specs/auth.md
  - scripts/check-publish.sh
  - deploy/publish.sh
---

## Decided
Por elección del usuario, los correos de verificación y contraseña salen desde el dominio principal. Sustituye para producción lo que piden el ticket #100 y la spec de cuentas (un subdominio).
El ensayo reconstruye sus imágenes de prueba antes de cada publicación, porque no tiene un registro del que volver a bajar una imagen borrada. El script de publicación no se cambió, porque en producción una imagen borrada se vuelve a descargar del registro.

## Tried and ruled out
Dar de alta un subdominio aparte para enviar: el usuario prefiere dejar el dominio principal.
Solo repetir la comprobación en GitHub: no sirvió, porque falló en los dos intentos con «pull access denied for suki-publish-check». En local, sin el arreglo, pasó una vez, así que el fallo no se reprodujo ahí.

## Watch out
La reputación de envío queda ligada al dominio principal.
In the code: deploy/README.md, EMAIL_FROM=noreply@sukis.net; docs/specs/auth.md aún dice send.<dominio>.
Que la causa sea la limpieza que deja 3 imágenes es una deducción a partir de ese error, porque no se vio la imagen borrarse.
In the code: scripts/check-publish.sh (versions), deploy/publish.sh (tail -n +4).
