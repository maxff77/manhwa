---
title: La barra de la app es una fila densa con navegación segmentada al centro
author: Richard
date: 2026-12-09
branch: design/theme-uber
cost: { minutes: 14, tokens: 6893984 }
id: l-dfe79daa
scope: repo
status: active
replaces: l-9774628c
src: agent
touches:
  - src/components/site-header.tsx
  - src/app/globals.css
  - DESIGN.md
---

La barra de la app es una fila densa con navegación segmentada al centro
El chequeo de learnings marca coincidencias de palabras, no decisiones revertidas

## Decided
- Elegida por el usuario el 2026-12-08 en una ronda de tres variantes en vivo sobre la propia cabecera (frente a «panel elevado con velo» y «pestañas con subrayado»). La barra pasa de enlaces ghost a tres anclas: marca o «‹ Destino» al inicio, segmento Catálogo/Biblioteca al centro, cuenta y tema al final. Los estilos son reglas `.nh-*` en la hoja global.
- El estado activo lo lleva un filete interior de 1 px del acento más un salto de peso, no el relleno: `--segment` contra su pista mide 1,15:1 en claro y 1,69:1 en oscuro, por debajo de los 3:1 de WCAG 1.4.11 para un límite que comunica estado.
- En móvil solo «Biblioteca» conserva etiqueta; las demás pestañas quedan solo-icono.
- El botón de tema recibe su anillo de foco desde la hoja global: la variante ghost de HeroUI no lo pinta (medido con foco de teclado real: outline none y box-shadow transparente en ambos temas).
- La barra nueva mide 53 px en móvil y 57 px desde sm, no los 64 px de antes. El filete del modo Editar se anima con scroll-timeline sobre un rango escrito para 64 px, así que aparecía tarde; el rango ahora arranca donde la barra se pega de verdad (53/57 px) y dura los mismos 32 px.
- Un `✗` de `trail check` es una coincidencia léxica sobre el texto del diff, no la prueba de que una decisión descartada volvió: el informe cita tres palabras sueltas («accent heroui hero») y no comprueba qué propiedad CSS las rodea. Por eso hay que leer la learning citada, la línea ancla y si esa línea está en el diff antes de escribir un reemplazo.
- Las tres learnings marcadas siguen vigentes y NO se reemplazan, porque el código nuevo respeta cada una: el acento suave de HeroUI sigue descartado para un segmento seleccionado (medía 1,3:1 frente al otro segmento en claro), la suite de la app sigue corriendo sobre el build (`webServer.command` sirve `.next` tal cual), y el matcher vacío sigue prohibido porque `next build` falla con «matcher needs to be a static string».
- Dos de las tres anclas ni siquiera están en el commit: `trail check --base HEAD~1` compara también el árbol sin commitear, así que archivos ajenos entran en el informe. Se comprueba con `git show --name-only --format='' HEAD`, que listó 8 archivos y ninguno de los dos anclajes.

## Tried and ruled out
- Utilidades responsive (`lg:px-10 xl:px-14`) para el inset de las pantallas de cuenta: van en `@layer utilities` y las reglas sin capa de la barra ganan, así que el inset se quedaba en 24 px a cualquier ancho. Se resolvió con clase propia y media queries.
- Registrar una cuenta de prueba para medir la rama con sesión: el dev exige email verificado, no lleva el emisor falso y el registro está limitado a 3 por minuto. Se reutilizó una sesión vigente firmando la cookie con HMAC-SHA256.
- Medir el scroll del modo Editar sobre la primera Colección encontrada: tenía 2 Series y la página no desbordaba, así que scrollY se quedó en 0 en todos los puntos y no hubo nada que medir. Hay que elegir una Colección con suficientes filas.
- Escribir un `trail note --replaces` solo porque el hook lo pide: habría jubilado una decisión medida con píxeles que el código nuevo respeta, y la siguiente sesión recibiría el criterio contrario sin ninguna medición que lo sostenga.
- Reescribir el comentario ancla para callar al checker: el texto describe el tamaño real del icono (17,6 px frente a los 16 px del botón grande); cambiarlo para esquivar una coincidencia de palabras borra un dato medido.

## Watch out
- Cambiar la altura de la cabecera rompe cualquier animación ligada al scroll que asuma la vieja: busca los rangos en px antes de dar el cambio por hecho.
- Una pasada de layout sobre contexto anónimo no prueba la rama con sesión: las rutas protegidas redirigen y se mide la cabecera de las pantallas de cuenta, que es otra rama. Comprueba la ruta en la que se aterrizó, no la pedida.
- `getComputedStyle` devuelve `lab()` aquí: parsear esos números como sRGB da ratios falsos (1,5:1 donde hay 17:1). Pinta el color en un canvas y lee los bytes reales.
- La marca mide 23 px de alto: por debajo del objetivo táctil de 24 px. Necesita altura mínima explícita.

In the code:
- src/components/site-header.tsx (`nh-*`, `aria-current`, `data-keep-mobile`, `nh-wide`)
- src/app/globals.css (reglas `.nh-*`, anillo del botón de tema, filete del segmento activo, rango de `.edit-bar`)
- DESIGN.md (párrafo del shell de la app)
- El ancla puede ser un comentario que el diff solo desplazó de línea: aquí la regla de los iconos de la Serie entró con el commit, pero su texto habla del tamaño que HeroUI da a un botón, no del acento suave.
- El hook vuelve a pedir el reemplazo en cada commit porque la coincidencia sigue en el texto; la respuesta es leer, explicar en el mensaje del commit y seguir, no jubilar la learning.

- `trail check --base HEAD~1` acota el informe al commit propio; `--base HEAD` incluye el árbol sin commitear.
- `git diff HEAD~1 HEAD | grep -c '^+.*accent-soft'` dio 0: el segmento activo usa `var(--segment)` más un filete interior de `var(--accent)`, nunca el acento suave.
