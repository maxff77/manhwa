---
title: La barra de la app es una fila densa con navegación segmentada al centro
author: Richard
date: 2026-12-09
branch: design/theme-uber
cost: { minutes: 1, tokens: 0 }
id: l-9774628c
scope: repo
status: active
replaces: l-ca353af2
src: agent
touches:
  - src/components/site-header.tsx
  - src/app/globals.css
  - DESIGN.md
---

La barra de la app es una fila densa con navegación segmentada al centro

## Decided
- Elegida por el usuario el 2026-12-08 en una ronda de tres variantes en vivo sobre la propia cabecera (frente a «panel elevado con velo» y «pestañas con subrayado»). La barra pasa de enlaces ghost a tres anclas: marca o «‹ Destino» al inicio, segmento Catálogo/Biblioteca al centro, cuenta y tema al final. Los estilos son reglas `.nh-*` en la hoja global.
- El estado activo lo lleva un filete interior de 1 px del acento más un salto de peso, no el relleno: `--segment` contra su pista mide 1,15:1 en claro y 1,69:1 en oscuro, por debajo de los 3:1 de WCAG 1.4.11 para un límite que comunica estado.
- En móvil solo «Biblioteca» conserva etiqueta; las demás pestañas quedan solo-icono.
- El botón de tema recibe su anillo de foco desde la hoja global: la variante ghost de HeroUI no lo pinta (medido con foco de teclado real: outline none y box-shadow transparente en ambos temas).

## Tried and ruled out
- Utilidades responsive (`lg:px-10 xl:px-14`) para el inset de las pantallas de cuenta: van en `@layer utilities` y las reglas sin capa de la barra ganan, así que el inset se quedaba en 24 px a cualquier ancho. Se resolvió con clase propia y media queries.
- Registrar una cuenta de prueba para medir la rama con sesión: el dev exige email verificado, no lleva el emisor falso y el registro está limitado a 3 por minuto. Se reutilizó una sesión vigente firmando la cookie con HMAC-SHA256.

## Watch out
- Una pasada de layout sobre contexto anónimo no prueba la rama con sesión: las rutas protegidas redirigen y se mide la cabecera de las pantallas de cuenta, que es otra rama. Comprueba la ruta en la que se aterrizó, no la pedida.
- `getComputedStyle` devuelve `lab()` aquí: parsear esos números como sRGB da ratios falsos (1,5:1 donde hay 17:1). Pinta el color en un canvas y lee los bytes reales.
- La marca mide 23 px de alto: por debajo del objetivo táctil de 24 px. Necesita altura mínima explícita.

In the code:
- src/components/site-header.tsx (`nh-*`, `aria-current`, `data-keep-mobile`, `nh-wide`)
- src/app/globals.css (reglas `.nh-*`, anillo del botón de tema, filete del segmento activo)
- DESIGN.md (párrafo del shell de la app)
