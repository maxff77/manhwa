---
version: 1
slug: "src-components-comment-thread-tsx"
primary_target: "src/components/comment-thread.tsx"
related_targets: ["src/components/comment-reactions.tsx","src/components/comment-editor.tsx","src/components/comment-body.tsx"]
---

# Comentarios: Hilo, Reacciones, editor e imágenes

Mode: Operate. Scope: rediseño de la sección de Comentarios dentro del mundo visual ya establecido (DESIGN.md, tema Uber de HeroUI). Público: quien acaba de leer un Capítulo en el móvil y quiere ver qué opinan los demás o contestar. Confirmado por el usuario el 2026-12-24.

- Barra de Hilo: «¿Qué te pareció…?» con las cinco Reacciones siempre visibles.
- Comentario: una fila de acciones; corazón a la vista, las demás usadas detrás y el resto en un selector. Reportar, Editar, Ocultar y Eliminar en «⋯».
- Hilo: la línea sale del avatar y pliega la rama.
- Editor: una caja; el formato se ve al escribir (negrita, cursiva, enlace, spoiler). El código del editor se descarga al tocar el campo.
- Imagen: miniatura antes de publicar y pantalla completa con zoom después. Sin recortar, girar, pegar ni arrastrar.
- Enlaces: solo cuentas con más de 24 h y con el dominio real a la vista. Corazón sin sesión: Entrar y vuelta al mismo Hilo.
- No cambia: límites, moderación, orden, permalinks y los 15 minutos para editar.

## Direction contract

- **THESIS:** La conversación va primero y los controles la acompañan. Rechaza la fila de emojis vacíos repetida bajo cada Comentario.
- **OWN-WORLD:** Monocromo de Suki, Geist, radios pequeños, sin tarjetas por Comentario. El color solo llega con emojis e imágenes; lo propio se marca con filo de acento y peso, como la navegación.
- **STORY:** Se entiende de un vistazo quién contesta a quién, se reacciona con un toque y se escribe viendo el resultado.
- **FIRST VIEWPORT:** Pregunta con cinco Reacciones, título con el orden, caja de escribir de una línea y el primer Comentario ya a la vista en 390 px.
- **FORM:** Extensión de una superficie existente; seed: none (pinned) «rediseño de Comentarios» con estructura confirmada por el usuario. Gesto propio: el corazón que salta al marcarse y la línea del hilo que pliega la rama.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance".
