---
title: "Las acciones de Leído van en un menú «⋮» por casilla, y un next dev viejo no ve un modelo Prisma nuevo"
author: Richard
date: 2026-12-01
branch: design/theme-uber
cost: { minutes: 20, tokens: 317048 }
id: l-82684d0a
scope: repo
status: active
src: agent
touches:
  - tests/read.spec.ts
  - "src/app/api/series/[slug]/chapters/[externalId]/read/route.ts"
  - src/components/chapter-menu.tsx
  - src/lib/db.ts
  - "src/app/series/[slug]/page.tsx"
---

## Decided
- En la página de la Serie, marcar/desmarcar Leído y «Marcar anteriores como leídos» viven en UN menú por casilla (Dropdown de HeroUI), no en un botón de marca de un toque más otro menú. Lo eligió el usuario (2026-11-30, #41): la casilla queda limpia en Series de 200+ Capítulos y el menú sirve luego para «Descargar» (#34). Marcar uno solo cuesta dos toques; el uso manual principal es marcar en bloque.
- Los puntos del menú van en vertical («⋮»): los horizontales («⋯», 14 px) pisaban «17,15» y «1234» en la casilla de 76 px. Con menú, los números de más de 3 caracteres bajan a text-base.
- El color de la casilla vive en el <li>, no en el enlace: el botón del menú es hermano del enlace (no puede ir dentro) y con `text-current` heredaba el color de la página; en «Nuevo» (fondo del acento) quedaba invisible en oscuro.
- «Leído» manda sobre «Nuevo»: una casilla Leída no lleva el fondo del acento.

## Tried and ruled out
- Esperar el nombre accesible exacto «Capítulo 2 Leído, 15 feb»: Chrome mete un espacio antes de la coma porque la fecha `sr-only` es absoluta (se bloquifica). Pasa igual con «Nuevo». Los tests usan regex.

## Watch out
- Tras añadir un modelo y correr `prisma generate`, un `next dev` ya abierto sigue con el cliente viejo: `src/lib/db.ts` lo guarda en `globalThis` en desarrollo, y `prisma.<modelo>` es `undefined` («Cannot read properties of undefined (reading 'findMany')») hasta reiniciar el servidor. El build de tests no lo sufre.
- `npx @reticlehq/server open` abre el navegador por defecto del sistema y comparte sus cookies: entrar ahí con un Usuario de prueba pisa la sesión de desarrollo del usuario.

In the code:
- src/components/chapter-menu.tsx (`ChapterMenu`: Dropdown + AlertDialog, `router.refresh()` tras cada cambio)
- src/app/series/[slug]/page.tsx (`readIds`, `unreadBefore`, `tone` en el <li>)
- src/app/api/series/[slug]/chapters/[externalId]/read/route.ts
- tests/read.spec.ts
