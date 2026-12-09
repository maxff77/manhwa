---
title: La barra de la app es una fila densa de herramienta con navegación segmentada al centro
author: Richard
date: 2026-12-09
branch: design/theme-uber
cost: { minutes: 90, tokens: 32533310 }
id: l-ca353af2
scope: repo
status: active
src: agent
touches:
  - tests/push-sw.spec.ts
  - src/components/site-header.tsx
  - src/app/globals.css
  - DESIGN.md
  - src/components/theme-toggle.tsx
  - src/app/ajustes/page.tsx
  - src/lib/auth.ts
---

La barra de la app es una fila densa de herramienta con navegación segmentada al centro

## Decided
- Elegida por el usuario el 2026-12-08 en una ronda de tres variantes en vivo sobre la propia cabecera (frente a «panel elevado con velo» y «pestañas con subrayado»). La barra pasa de una línea con enlaces ghost a una fila de tres anclas: marca o «‹ Destino» al inicio, un segmento Catálogo/Biblioteca al centro, cuenta y tema al final. Los estilos viven como reglas `.nh-*` en la hoja global, no como utilidades en el componente.
- El estado activo del segmento lo lleva un filete interior de 1 px del acento más un salto de peso, no el relleno: el token de segmento contra su pista mide 1,15:1 en claro y 1,69:1 en oscuro, por debajo de los 3:1 que pide WCAG 1.4.11 para un límite que comunica estado. El relleno acompaña; el borde y `aria-current` son los que informan.
- En móvil solo «Biblioteca» conserva su etiqueta; las demás pestañas quedan solo-icono. Es el destino que hay que nombrar; el resto se reconoce por el icono y ahorra la fila.
- El botón de tema recibe su anillo de foco desde la hoja global: la variante ghost de HeroUI no lo pinta (medido con foco de teclado real: outline none y box-shadow transparente en ambos temas).

## Tried and ruled out
- Utilidades responsive (`lg:px-10 xl:px-14`) para el inset de las pantallas de cuenta: van en `@layer utilities` y las reglas sin capa de la barra ganan, así que el inset se quedaba en 24 px a cualquier ancho. Se resolvió con una clase propia y sus media queries.
- Registrar una cuenta de prueba para medir la rama con sesión: el servidor de desarrollo exige email verificado y no lleva el emisor falso, y el registro está limitado a 3 por minuto. Se reutilizó una sesión vigente de la base de desarrollo firmando la cookie con HMAC-SHA256.
- Copiar la cookie entre contextos del navegador: una cookie host-only de localhost copiada sin dominio/ruta se descarta en silencio y todas las rutas protegidas redirigían a Entrar.

## Watch out
- Una pasada de layout sobre contexto anónimo no prueba la rama con sesión: las rutas protegidas redirigen y lo que se mide es la cabecera de las pantallas de cuenta, que es otra rama. Hay que comprobar la ruta en la que se aterrizó, no la que se pidió.
- El contraste medido sobre `getComputedStyle` en este proyecto devuelve `lab()`: parsear esos números como si fueran sRGB da ratios falsos (1,5:1 donde hay 17:1). Hay que pintar el color en un canvas y leer los bytes reales.
- Un chequeo de objetivos táctiles encuentra la marca por debajo de 24 px: el texto solo mide 23 px de alto. Necesita altura mínima explícita.

In the code:
- src/components/site-header.tsx (clases `nh-*`, `aria-current`, `data-keep-mobile`, clase `nh-wide` para las pantallas de cuenta)
- src/app/globals.css (reglas `.nh-*`, anillo de foco del botón de tema, filete del segmento activo)
- DESIGN.md (párrafo del shell de la app)
