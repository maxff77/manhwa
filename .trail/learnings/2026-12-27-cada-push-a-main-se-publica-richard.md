---
title: "Cada push a main se publica solo con una llave que solo puede publicar un commit, y volver atrás no deshace las migraciones"
author: Richard
date: 2026-12-27
branch: main
cost: { minutes: 11, tokens: 998774 }
id: l-33f90bbc
scope: repo
status: active
src: agent
touches:
  - scripts/check-publish.sh
  - deploy/publish.sh
  - ".github/workflows/check.yml"
  - deploy/README.md
---

## Decided
#98: la publicación es un trabajo más de la comprobación, para que no salga nada sin pasar las pruebas. La llave de publicación está limitada a una sola orden en el servidor y los secretos solo llegan a main. Se copia la base antes de migrar; sin copia no se publica. Como el registro de Actions es público, la salida del servidor no se muestra. El flujo aparte que construía la imagen desde ramas de publicación se elimina.

## Tried and ruled out
Volcar los registros de la app al fallar: quedarían a la vista de cualquiera. Restaurar encima de la base migrada: se descartó por recrear la base vacía antes de restaurar, para que no queden tablas posteriores.

## Watch out
A la fecha de esta nota el flujo no ha corrido en GitHub ni contra el servidor; solo pasó el ensayo local. La publicación queda apagada hasta que una persona prepare la llave y los secretos. El script de publicación no se actualiza solo en el servidor. Volver atrás deja el esquema nuevo.

In the code:
- .github/workflows/check.yml (trabajo publish, variable PUBLISH, environment production)
- deploy/publish.sh, deploy/README.md
- scripts/check-publish.sh (ensayo)
- sustituye a .github/workflows/image.yml y a las ramas publicar/
