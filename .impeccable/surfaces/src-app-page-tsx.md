---
version: 1
slug: "src-app-page-tsx"
primary_target: "src/app/page.tsx"
related_targets: []
---

# Home (`/`)

Mode: Operate. Visitante hispanohablante, sobre todo en móvil, sin sesión. Tarea: ver qué Series tienen Capítulo nuevo y abrir una; filtrar por uno o varios géneros. Sin buscador en esta superficie (decidido 2026-11-25; otro ticket).

Contenido real: 896 Series, 64 géneros (Acción cubre 759), títulos de hasta 112 caracteres, números de Capítulo decimales, 13 Series sin portada, 4 sin Capítulos.

## Direction contract

THESIS: La home es una estantería de carriles de portadas: lo nuevo primero, después un carril por género grande. Rechaza la rejilla única de 20 tarjetas con los géneros como lista de enlaces al pie.

OWN-WORLD: Monocromo Uber de DESIGN.md: lienzo gris 97 %, texto casi negro, acento negro (blanco en oscuro), radios de 4 px, Geist. El único color lo ponen las portadas, enteras a 7:12 y con una sombra de sus propios colores; título, Capítulo y tipo van debajo, sobre la página, sin caja ni nada encima del dibujo (2026-12-25). Filtro de géneros como TagGroup de HeroUI; el seleccionado es sólido negro con marca de verificación.

STORY: El visitante ve en un vistazo qué salió y cuándo («hace 2 días»), toca una portada y llega a la Serie. Si quiere un género, marca uno o varios chips y la home se convierte en la rejilla filtrada, con URL compartible.

FIRST VIEWPORT: Barra (Suki + tema). «Catálogo» y recuento de Series. Fila desplazable de chips de género por popularidad. Carril «Últimos capítulos» con portadas grandes (160 px en móvil); asoma el carril del primer género. En escritorio, botones de desplazamiento del carril.

FORM: Carriles de portadas, posición 6 de 7 en la lista ordenada. seed:b16cab2a1c8f9a5d

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
