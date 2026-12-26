---
title: El rediseño de Comentarios lleva un editor donde el formato se ve al escribir y solo el corazón a la vista en cada Comentario
author: Richard
date: 2026-12-24
branch: main
cost: { minutes: 7, tokens: 188265 }
id: l-e523b313
scope: repo
status: active
src: agent
touches:
  - docs/specs/comments.md
  - src/components/comment-thread.tsx
  - src/components/mention-field.tsx
  - src/lib/mentions.ts
  - src/lib/notifications.ts
  - src/components/moderation-queue.tsx
---

## Decided
Elegido por el usuario el 2026-12-23. El plan completo aún no está confirmado y no hay código.
- Editor: negrita, cursiva, enlace y spoiler se ven con su formato mientras se escribe. Esto revierte la especificación, que dejaba fuera el Markdown y los enlaces pulsables.
- Reacciones: en la Serie y el Capítulo, las cinco siempre visibles, porque ahí la pregunta es qué te pareció. En un Comentario, solo el corazón y un botón de emoji para las demás, porque casi siempre se quiere decir «me gustó».
- Imágenes: miniatura antes de publicar y pantalla completa con zoom después. Nada más.

Propuesto por el agente, sin confirmar: guardar el formato como texto con marcas para no migrar la base; mostrar también las otras Reacciones ya usadas; enlaces solo en cuentas con más de 24 h y con el dominio real visible; llevar a Entrar a quien toque el corazón sin sesión.

In the code: docs/specs/comments.md (Formato del texto, Fuera de alcance), src/components/comment-thread.tsx, src/components/mention-field.tsx.

## Tried and ruled out
- Campo de texto con símbolos y vista previa: no añade librería, pero en el móvil los símbolos estorban. El usuario prefirió ver el formato al escribir.
- Recortar, girar o dibujar sobre la imagen: el usuario eligió solo ver.
- Los cinco emojis siempre visibles en cada Comentario, como hoy: tapan la conversación. En una captura con 7 Comentarios salían 42 botones de opción.

## Watch out
- La librería de editor pesa entre 131 y 143 KB comprimidos (medido con esbuild: Lexical 0.54.0 y Tiptap 3.35.3, sin React). La idea es descargarla solo al tocar el campo. No se ha elegido entre las dos.
- La cursiva no puede usar guion bajo: los username lo admiten.
- Una dirección con `/@nombre` contaría como Mención con la expresión actual (deducido al leerla, sin probar).
- El extracto de la campana y la cola de moderación leen el texto en crudo: mostrarían las marcas.

In the code: src/lib/mentions.ts (MENTION), src/lib/notifications.ts (excerptOf), src/components/moderation-queue.tsx.
