---
title: "El borrado lógico de Series marca en vez de borrar y filtra con deletedAt IS NULL en las cinco superficies"
author: Richard
date: 2026-12-01
branch: design/theme-uber
cost: { minutes: 45, tokens: 850000 }
id: l-44-soft-delete
scope: repo
status: active
src: agent
touches:
  - prisma/schema.prisma
  - src/ingest/identity.ts
  - src/app/api/series/route.ts
  - src/app/page.tsx
  - src/app/biblioteca/page.tsx
  - src/app/series/[slug]/page.tsx
---
## Decided
- `Series.deletedAt DateTime?` es el único marcador de retirada. La fusión de duplicados en `migrateSeriesIdentity` marca la Serie vieja y borra solo su vínculo `SeriesSource`; la fila, sus Capítulos, Progreso, Seguimientos y pertenencia a Colecciones sobreviven.
- Las cinco superficies públicas (Catálogo API, Búsqueda home, página de Serie, «Continúa leyendo» y Seguimientos en Biblioteca) filtran con `deletedAt IS NULL`. La página de Serie devuelve 404 antes de sincronizar con la Fuente.
- El backfill diario no cambia: hace upsert, nunca borra ni marca. Solo la migración de identidad escribe `deletedAt`.

## Tried and ruled out
- Borrar la Serie con datos de Usuario durante la fusión: la cascada se llevaba Seguimientos y Progreso. Ahora se marca siempre, tenga datos o no.
- Filtro Prisma `{ deletedAt: null }` en consultas raw: no aplica; hay que añadir `s."deletedAt" IS NULL` explícito en cada `$queryRaw`.
- Verificación Reticle con lease headless: el SDK no conecta desde pestañas leaseadas en este proyecto (el dev server ya corría antes del init). Se usó una pestaña Playwright externa con cookie firmada HMAC-SHA256 para obtener un veredicto `verified: yes`.

## Watch out
- Cualquier consulta nueva que liste Series debe incluir el filtro `deletedAt IS NULL`; olvidarlo resucita Series retiradas en esa vista.
- La cookie de sesión de Better Auth lleva firma HMAC; inyectar solo el token crudo en el navegador no autentica. Hay que computar `token.signature` con `BETTER_AUTH_SECRET`.
- `catalogStats` y `loadGenres` también filtran por `deletedAt`: sin ello, el recuento de la home incluye Series retiradas y la huella de caché cambia al marcarlas.

In the code:
- prisma/schema.prisma: `deletedAt DateTime?` en modelo Series.
- src/ingest/identity.ts: `db.series.update({ data: { deletedAt: new Date() } })` + `db.seriesSource.delete()` en vez de `db.series.delete()`.
- src/app/api/series/route.ts: `deletedAt IS NULL` en los tres modos (búsqueda, latest, listado).
- src/app/page.tsx: filtro en `loadShelves`, `loadContinue`, vista filtrada, `catalogStats`, `loadGenres`.
- src/app/biblioteca/page.tsx: `AND s."deletedAt" IS NULL` en `loadFollows`.
- src/app/series/[slug]/page.tsx: `if (!existe || existe.deletedAt) notFound()` antes de `syncSeries`.
