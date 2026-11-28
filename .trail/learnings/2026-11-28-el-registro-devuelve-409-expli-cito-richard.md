---
title: El registro devuelve 409 explícito y los POST con cookie exigen Origin
author: Richard
date: 2026-11-28
branch: design/theme-uber
cost: { minutes: 1, tokens: 0 }
id: l-1a1921eb
scope: repo
status: active
src: agent
touches:
  - src/lib/auth.ts
  - tests/support/auth.ts
  - tests/support/db.ts
  - src/lib/email.tsx
  - playwright.config.ts
  - package.json
---

## Decided
- El ticket #26 pide email duplicado → 409 y username duplicado → 409. Better Auth responde 200 con un Usuario sintético para el email repetido (anti-enumeración) y 400 para el username repetido. Se decidió cumplir el ticket: un hook before comprueba la unicidad del username contra Prisma y lanza CONFLICT, y un hook after detecta que el id devuelto no existe en la base y lanza CONFLICT. Esto revela si un email está registrado; es una decisión explícita del spec, no un descuido.
- El nombre vacío se rellena con la parte local del email en el hook before de /sign-up/email: Better Auth exige name NOT NULL y no lo hace por su cuenta.
- El emisor de email es inyectable por EMAIL_SENDER=fake; guarda los mensajes en memoria del proceso de la app y se leen por GET /api/test/emails. Los tests nunca fabrican tokens: abren el enlace real del email.

## Tried and ruled out
- src/proxy.ts con matcher vacío para los redirects optimistas de páginas protegidas: next build falla con «matcher needs to be a static string or array of static strings». No hay ninguna página protegida todavía (Biblioteca es #30), así que el archivo se borró en vez de inventarle una ruta.
- Mover las rutas stub de follow/progress a [id] para casar con <seriesId> del spec: Next rechaza dos nombres dinámicos distintos en el mismo nivel («You cannot use different slug names for the same dynamic path»). Se quedan en [slug], como /chapters/[externalId].

## Watch out
- Todo POST a Better Auth que lleva cookie valida el header Origin (CSRF). El request de Playwright no lo manda: sin él, sign-out responde 403 MISSING_OR_NULL_ORIGIN. Y sin cuerpo JSON responde 415. Los helpers de tests mandan ambos.
- La bandeja del emisor falso vive en el proceso de la app, no en la base: truncar tablas no la vacía. tests/support/db.ts hace DELETE /api/test/emails junto al TRUNCATE o los emails del test anterior se mezclan.
- BETTER_AUTH_SECRET tiene que estar presente al construir, no solo al arrancar: next build recolecta page data y Better Auth lanza «You are using the default secret». Por eso build:test lo exporta.
- Al mover o borrar una ruta, .next/types/validator.ts y .next/dev/types/validator.ts siguen importando la vieja y tsc falla. Hay que borrar esos directorios generados antes de volver a comprobar tipos.

In the code:
- src/lib/auth.ts (hooks before/after de /sign-up/email, useSecureCookies según BETTER_AUTH_URL)
- src/lib/email.tsx + src/app/api/test/emails/route.ts (emisor inyectable y bandeja)
- tests/support/auth.ts (ORIGIN, signOut, verifiedUser), tests/support/db.ts (vaciado de bandeja)
- package.json build:test, playwright.config.ts webServer.env
- Commit 4da0893. Suite completa: 59 passed. Reticle verificó registro → verificación → sesión (verified: yes).
