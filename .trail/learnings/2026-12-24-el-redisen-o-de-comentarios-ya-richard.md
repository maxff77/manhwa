---
title: "El rediseño de Comentarios ya está hecho: cómo se ve el formato al escribir, qué se descartó en el visor de imágenes y qué detalles pierden texto o foco"
author: Richard
date: 2026-12-24
branch: main
cost: { minutes: 1, tokens: 6347 }
id: l-7d858157
scope: repo
status: active
replaces: l-e523b313
src: agent
touches:
  - src/components/comment-thread.tsx
  - docs/specs/comments.md
---

## Decided
Elegido y confirmado por el usuario el 2026-12-24.
- Editor: negrita, cursiva, enlace y spoiler se ven con su formato mientras se escribe. El texto se guarda con marcas, para no migrar la base. El editor se descarga al tocar la caja; hasta entonces es un campo normal, y sin conexión lo sigue siendo.
- Enlaces pulsables solo en cuentas con más de 24 h y siempre con el dominio real a la vista, porque el texto del enlace lo escribe cualquiera.
- Reacciones: en la Serie y el Capítulo, las cinco siempre visibles. En un Comentario, el corazón, las que alguien usó y un botón para el resto. Sin sesión, el corazón lleva a Entrar y vuelve al mismo Comentario.
- Imágenes: miniatura antes de publicar y pantalla completa con zoom. Nada más. El tamaño va en el nombre del archivo guardado, así el Hilo reserva el sitio sin una columna nueva.
- Lo que uno publica se le muestra siempre, aunque el orden, la paginación, el corte de la sangría o una rama abierta aparte lo hubieran escondido.

In the code: docs/specs/comments.md, DESIGN.md (Hilo, Comment editor, Image viewer), src/lib/comment-rich-text.ts (Tiptap 3.35.3), src/lib/comment-images.ts (imageOf).

## Tried and ruled out
- Las transiciones de vista del navegador para que la imagen viaje de su miniatura a pantalla completa: HeroUI las apaga en la raíz, el Modal nace oculto un fotograma y Chrome pinta vacío un fondo fijo si la página está muy bajada. Se sustituyeron por una animación propia, que además se puede interrumpir.
- Campo de texto con símbolos y vista previa: en el móvil los símbolos estorban.
- Recortar, girar, pegar, arrastrar o dibujar: el usuario eligió solo ver.
- Los cinco emojis siempre visibles en cada Comentario: tapaban la conversación.

## Watch out
- Tiptap pide el foco un fotograma tarde. Al cambiar el campo normal por el editor quedaban entre 10 y 15 ms sin nada enfocado, y lo tecleado ahí se perdía (2 de 3 intentos). Hay que enfocar la vista a mano en el mismo paso.
- React Aria se queda la tecla Escape en un campo con manejador de teclado propio: el cuadro del enlace no se cerraba nunca hasta dejarla pasar.
- React Aria también corta el mousedown de sus botones: para que una herramienta no quite el foco (y cierre el teclado del móvil) hay que cancelarlo en la fase de captura.
- «Editar» sale de un menú, y mientras se cierra la página no admite foco: se insiste hasta conseguirlo.
- La cursiva no puede usar guion bajo: los username lo admiten.
- Las fotos de perfil de Google y Discord no se ven en el Hilo: la política de imágenes de la página solo admite las propias. Es anterior al rediseño y está sin decidir.

In the code: src/components/comment-editor.tsx (load, LinkButton, toolbar), src/components/comment-body.tsx (glide, shown), next.config.ts (img-src).
