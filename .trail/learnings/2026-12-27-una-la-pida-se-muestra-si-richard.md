---
title: "Una lápida se muestra si queda algo visible debajo a cualquier profundidad, y lo oculto corta la cadena"
author: Richard
date: 2026-12-27
branch: main
cost: { minutes: 5, tokens: 583052 }
id: l-487b623e
scope: repo
status: active
src: agent
touches:
  - tests/comments.spec.ts
  - src/lib/comments.ts
---

## Decided
- Un Comentario eliminado queda como lápida si debajo, a cualquier profundidad, hay algo que quien consulta ve. Mirar solo a los hijos directos dejaba huérfana la Respuesta visible cuando se eliminaban en cadena las de arriba (#73, #80).
- Se sube desde lo visible mientras el padre esté eliminado, con una consulta recursiva por Serie. Lo oculto que quien consulta no ve corta la cadena, para que moderar no reaparezca.

## Tried and ruled out
- Un filtro de Prisma sobre las Respuestas: no expresa profundidad arbitraria.

## Watch out
- La consulta recorre los Comentarios de la Serie en cada lectura de Hilo, rama o permalink. Si pesa, un contador de descendientes visibles en la fila.
- Esto cierra el primer hueco de la nota de #73 sobre lápidas encadenadas; el resto de esa nota no cambia.

In the code: src/lib/comments.ts (visibleWhere, branchOpen devuelve la Serie), tests/comments.spec.ts (caso «cadena de eliminados»).
