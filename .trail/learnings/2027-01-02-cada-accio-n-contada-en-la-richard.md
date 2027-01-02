---
title: "Cada acción contada en la analítica lleva la página donde ocurrió, así que la privacidad no puede prometer que no se sabe qué Serie fue"
author: Richard
date: 2027-01-02
branch: main
cost: { minutes: 24, tokens: 4473685 }
id: l-9db6cb31
scope: repo
status: active
src: agent
touches:
  - "src/app/api/series/[slug]/follow/route.ts"
  - src/app/estadisticas/route.ts
  - src/app/gustos/page.tsx
  - src/app/privacidad/page.tsx
  - src/components/auth-form.tsx
  - src/components/catalog-search.tsx
  - src/components/chapter-selection.tsx
  - src/components/follow-button.tsx
  - src/components/new-account.tsx
  - src/components/reader.tsx
---

## Decided
- Las acciones (#117) viajan como nombre más la dirección y el título limpios de la página. El texto de privacidad lo dice así: sin decir quién ni qué se buscó.
- Un Seguimiento solo cuenta si el servidor creó la fila, porque una pestaña desactualizada puede repetir la petición.
- Un Capítulo solo cuenta como terminado si en esa visita también se bajó de verdad, para que no haya terminado sin empezado.

In the code: src/lib/track.ts, cabecera Follow-Created en la ruta de follow, pastStart en src/components/reader.tsx.

## Tried and ruled out
- Decir en privacidad que la Serie no se revela: es falso, la dirección de la página la incluye.
- Confirmar cada acción solo con Reticle: para varias dio unknown porque no guarda el cuerpo de la respuesta, y no distingue qué acción fue.

## Watch out
- Para comprobar acciones en la app hace falta un Umami falso que anote lo que recibe, y la app configurada apuntando a él (UMAMI_SCRIPT_URL y UMAMI_WEBSITE_ID).
