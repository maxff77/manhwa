---
title: "Google solo ve las Series, el Catálogo y las páginas públicas; los Capítulos quedan ocultos por ahora"
author: Richard
date: 2026-12-29
branch: seo-basico
cost: { minutes: 15, tokens: 1682597 }
id: l-1521531c
scope: repo
status: active
src: agent
touches:
  - next.config.ts
  - deploy/sukis.caddy
---

## Decided
Acordado con el usuario el 2026-12-28. Se busca aparecer por el nombre de cada obra. Los Capítulos no se indexan hasta tener datos de búsqueda, porque serían miles de páginas casi iguales. El Catálogo con filtros o búsqueda tampoco, por contenido repetido. El título de cada Serie no dice «manhwa» porque la Fuente no informa el tipo.
## Tried and ruled out
Bloquear con robots.txt lo que no debe salir: el buscador no llegaría a leer el noindex, así que se usa la cabecera.
## Watch out
El sitio de www en la configuración del proxy del servidor no se publica solo: hay que añadirlo a mano. Una página pública nueva hay que sumarla al sitemap.
In the code: next.config.ts (X-Robots-Tag), src/app/sitemap.ts, deploy/sukis.caddy, tests/seo.spec.ts.
