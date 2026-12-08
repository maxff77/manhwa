---
title: El modo Editar de una Colección pinta por delante del servidor sin tocar la cola de escrituras
author: Richard
date: 2026-12-06
branch: design/theme-uber
cost: { minutes: 17, tokens: 432316 }
id: l-256f2f5a
scope: repo
status: active
src: agent
touches:
  - src/components/collection-editor.tsx
  - "src/app/biblioteca/colecciones/[id]/page.tsx"
  - src/app/globals.css
  - src/components/site-header.tsx
  - DESIGN.md
---

## Decided
- 2026-12-06, rediseño del modo Editar pedido como «mejorar la UI/UX lo máximo posible»: barra fija con estado de guardado y «Listo» en el sitio exacto de «Editar», nombre como título editable, lista agrupada y numerada, y en `lg` el buscador como columna fija a la derecha de la lista.
- Quitar y añadir son optimistas solo en lo pintado: `leaving` (Set) pliega la fila al instante y `adding` (Map) la pinta al final. Ninguno toca `known`; la cola `serial` sigue construyendo cada PATCH desde la lista del servidor. Así se mantiene la garantía de #49 (un PATCH con lista vieja borra Series).
- La fila quitada no se desmonta: queda `inert`, plegada (grid-rows 1fr → 0fr) y sin `data-testid` hasta que el refresh ya no la trae. Desmontarla al instante haría saltar la lista y mataría la animación de salida.
- Se quitó `isDisabled={pending}` de «Quitar» y «Añadir»: la cola ya serializa, y deshabilitar toda la lista mientras dura el refresh la hacía parpadear. Una fila `inert` o un resultado ya «Añadida» no se puede pulsar dos veces.
- Tras pulsar «Añadir» con el teclado, el foco salta al siguiente «Añadir» (o vuelve al buscador): el botón desaparece y el foco se perdía en el documento.
- La cabecera no repite «Biblioteca» cuando «‹ Biblioteca» ya sube a ella; eso arreglaba el desborde a 390 px de la nota del 6 de diciembre.

## Tried and ruled out
- Título a lo ancho de las dos columnas: el subrayado discontinuo cruzaba la página y parecía un separador. Ahora el título vive en la columna de la lista y mide su texto (`field-sizing: content`, con ancho completo de reserva en Firefox).

## Watch out
- El estilo en línea de dnd-kit (`transition`) pisa cualquier clase: plegar y desplegar van en esa misma cadena, y «reducir movimiento» se aplica con `.edit-row { transition-property: opacity !important }` en globals.css.
- En una pestaña de Reticle en segundo plano la fila recién añadida se queda en su `@starting-style` (0fr) hasta que la pestaña se ve; Reticle avisa «hiddenTarget» al pulsar su «Quitar». No es un fallo de la app.

In the code: src/components/collection-editor.tsx (`leaving`, `adding`, `display`, `add`, `removeSeries`), src/app/globals.css (`.edit-bar`, `.edit-row`), src/components/site-header.tsx.
