---
title: La primera publicación construye la imagen en GitHub y solo las consultas a la Fuente salen por un proxy
author: Richard
date: 2026-12-27
branch: publicar/primera
cost: { minutes: 44, tokens: 2790656 }
id: l-bafd2f1b
scope: repo
status: active
src: agent
touches:
  - ".github/workflows/image.yml"
  - ".env.example"
  - deploy/README.md
  - deploy/compose.yml
  - deploy/sukis.caddy
  - package-lock.json
  - package.json
  - src/sources/http.ts
  - tests/contract/proxy.spec.ts
---

## Decided
#97: las peticiones a la Fuente salen por un proxy WARP propio de Suki porque su API bloquea la IP del servidor; el usuario eligió eso antes que cambiar de servidor. El resto de la app sale directo. La imagen la construye GitHub y el servidor la descarga.
## Tried and ruled out
Enviar la imagen desde el equipo local por SSH: a la velocidad de subida medida habrían sido horas.
Usar el fetch de Node con el agente de proxy de la librería undici: no admite el agente de otra versión, así que con proxy se usa el fetch de la librería.
El primer envío de la imagen al registro de GitHub se rechazó; pasó al declarar en la imagen de qué repositorio viene.
## Watch out
El bloqueo se esquiva, no está resuelto: el proxy puede dejar de servir cualquier día y el Catálogo dejaría de actualizarse.
El repositorio es público: no escribir direcciones, rutas ni detalles del servidor.
In the code:
- src/sources/http.ts (SOURCE_PROXY_URL, proxyTunnel)
- tests/contract/proxy.spec.ts
- deploy/compose.yml (servicio warp)
- .github/workflows/image.yml (ramas publicar/, label org.opencontainers.image.source)
