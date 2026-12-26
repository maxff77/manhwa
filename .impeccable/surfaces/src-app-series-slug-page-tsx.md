---
version: 1
slug: "src-app-series-slug-page-tsx"
primary_target: "src/app/series/[slug]/page.tsx"
related_targets: []
---

# Serie (`/series/[slug]`)

Mode: Operate. Visitante hispanohablante, sobre todo en móvil. Tarea: seguir leyendo donde iba, encontrar un Capítulo concreto o entrar en los Comentarios, sin que importe cuántos Capítulos haya. El usuario insiste: «nosotros vendemos por lo visual».

Respuestas fijadas (2026-12-25): se quitan los meses y los Capítulos van por tramos con un campo para ir a un número; los Comentarios quedan a un toque, con su número siempre visible; la portada tiñe toda la página y los botones siguen monocromos. Confirmado con el plan: la página sigue el tema claro u oscuro, y en móvil la sinopsis (dos líneas) solo sale a quien aún no empezó la Serie.

Contenido real: 904 Series; hasta 275 Capítulos (508 Series tienen justo 40 en la base de desarrollo y crecen al visitarlas); títulos de hasta 112 caracteres; 17 sin sinopsis, 14 sin portada, sin autores en el Catálogo real; números decimales (192,1). Portadas de 230 px de ancho: nunca se muestran más grandes.

Medido antes del cambio en una Serie de 212 Capítulos: Comentarios a 9,3 pantallas en móvil y 7,2 en escritorio.

## Direction contract

THESIS: La Serie es una sola pantalla con tres pestañas fijas (Capítulos, Comentarios, Ficha) dentro del ambiente de color de su portada. Rechaza la página larga donde lo de abajo se paga bajando.

OWN-WORLD: Monocromo Uber de DESIGN.md, Geist, casillas de 4 px. El único color es la portada, desenfocada detrás de toda la página; casillas, campos y barras son capas translúcidas sobre ella, y el texto secundario sale del color del texto, no de un gris. La selección es el acento sólido.

STORY: El visitante reconoce la Serie por su color, pulsa «Continuar · Cap. N» o «Empezar a leer», o toca una pestaña. Al bajar, la pestaña y el botón de seguir leyendo siguen ahí.

FIRST VIEWPORT: Móvil: portada centrada, título, estado, «Continuar» con «Último» al lado, Seguir y Colecciones, y las pestañas con sus números; debajo, los tramos y las primeras filas de casillas. Escritorio: portada de 230 px y botones fijos a la izquierda; a la derecha título grande, sinopsis a tres líneas, géneros, pestañas y rejilla de ocho columnas. Gesto propio: al bajar, la cabecera se condensa en una barra con la portada pequeña, el título y «Continuar» encima de las pestañas.

FORM: Pestañas, posición 1 de 7 en la lista ordenada, elegida por el usuario entre las tres repartidas. seed:408f640d92dc5cb2. Boceto: `.impeccable/mocks/decision/serie-pestanas.html`

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
