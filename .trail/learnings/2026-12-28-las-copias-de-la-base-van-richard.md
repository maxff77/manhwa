---
title: "Las copias de la base van a R2 con llave propia y, si R2 falla, la publicación sigue"
author: Richard
date: 2026-12-28
branch: main
cost: { minutes: 14, tokens: 830595 }
id: l-426c2b0e
scope: repo
status: active
src: agent
touches:
  - deploy/README.md
  - deploy/backup.sh
  - deploy/publish.sh
  - deploy/suki-backup.service
  - deploy/suki-backup.timer
  - scripts/check-publish.sh
---

## Decided
#99, confirmado por el usuario. La base se copia cada día y antes de cada publicación a un bucket de R2 distinto del de las imágenes, con una llave que la app no puede leer. Si R2 falla al publicar, se publica igual: la copia local ya protege la migración y una caída de R2 no debe frenar un arreglo urgente. El borrado a los 14 días en R2 es una regla del bucket. La prueba automática copia, sube, baja y restaura contra un R2 falso.

## Tried and ruled out
Frenar la publicación si R2 no responde: un fallo de R2 o de su llave bloquearía todas las publicaciones. Probar solo a mano contra el bucket real: un fallo futuro no se detectaría solo.

## Watch out
El R2 falso no comprueba el R2 real ni la regla de borrado: hay que verificarlos a mano. Los scripts del servidor no se actualizan solos.

In the code:
- deploy/backup.sh, deploy/publish.sh, backup.env en el servidor
- deploy/suki-backup.service, deploy/suki-backup.timer
- scripts/check-publish.sh
