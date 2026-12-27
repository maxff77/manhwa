---
title: "La página de privacidad describe lo que el código guarda hoy, y al borrar una cuenta los Comentarios y sus imágenes se quedan sin nombre"
author: Richard
date: 2026-12-27
branch: main
cost: { minutes: 6, tokens: 969955 }
id: l-ebb75d25
scope: repo
status: active
src: agent
touches:
  - tests/legal-pages.spec.ts
  - prisma/schema.prisma
  - src/lib/auth.ts
---

## Decided
#94: contacto y privacidad son públicas y se enlazan desde un pie común; el pie no va en el lector. La privacidad es un borrador que el operador revisa antes de producción, y cada afirmación debe salir del código, no de una plantilla. Por eso avisa que borrar la cuenta no borra los Comentarios: quien no quiera dejarlos tiene que eliminarlos antes.

In the code: src/app/privacidad/page.tsx, src/app/contacto/page.tsx, src/components/site-footer.tsx, tests/legal-pages.spec.ts. En prisma/schema.prisma, Comment.author usa onDelete: SetNull; no hay limpieza de imágenes al borrar la cuenta en src/lib/auth.ts.

## Watch out
Si cambia lo que se guarda (esquema, proveedores externos, datos en el navegador) o lo que borra la cuenta, hay que cambiar el texto de privacidad en el mismo cambio. Las pruebas solo miran que las secciones existan, no que el texto sea cierto.
