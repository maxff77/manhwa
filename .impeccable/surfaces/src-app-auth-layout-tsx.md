---
version: 1
slug: "src-app-auth-layout-tsx"
primary_target: "src/app/(auth)/layout.tsx"
related_targets: ["src/app/(auth)/entrar/page.tsx","src/app/(auth)/registro/page.tsx","src/app/(auth)/recuperar/page.tsx","src/app/(auth)/restablecer/page.tsx"]
---

# Cuentas: Entrar, Crear cuenta, Recuperar, Restablecer (`(auth)`)

Mode: Operate. Llega un visitante, casi siempre en el móvil. Quiso seguir una Serie o guardar su Progreso y la app le pidió una cuenta (`?next=`). Tarea: entrar en un toque con Google o Discord, o con email y contraseña, y volver a `next`. Crear cuenta termina en «Revisa tu email», que nombra el email y deja reenviar el enlace o cambiar de email.

Decidido con el usuario (2026-11-30): pantalla partida en escritorio, con portadas. Se pueden cambiar textos y actualizar los tests. El mosaico no lleva frase, solo la marca (quitada a petición del usuario el 2026-11-30). Se quita «Nombre (opcional)» del registro.

## Direction contract

THESIS: La puerta de la cuenta es la estantería misma. En escritorio, la mitad izquierda son columnas de portadas reales del Catálogo que bajan despacio, como un webtoon. Rechaza el formulario estrecho que flota solo en un lienzo vacío.

OWN-WORLD: Monocromo Uber de DESIGN.md: lienzo gris 97 %, texto casi negro, acento negro (blanco en oscuro), radios de 4 px, Geist. El único color lo ponen las portadas 2:3. Google lleva su «G» de color y Discord su logo en `currentColor`. El campo de contraseña lleva un botón de ojo y el de nombre de usuario un prefijo «@».

STORY: El visitante reconoce el Catálogo que estaba leyendo. Elige Google o Discord en un toque, o escribe su email y su contraseña, y vuelve a la página de la que venía. Si se registra, ve a qué email fue el enlace y qué hacer si no le llega.

FIRST VIEWPORT: Escritorio ≥1024 px: debajo de la barra, una rejilla de dos columnas. A la izquierda, un panel a sangre con 4 columnas de portadas en deriva vertical. Un degradado lleva a `background` en el pie, donde va la marca «Suki» en grande. A la derecha, el formulario centrado, de 400 px como máximo: título, Google, Discord, «o con tu email», campos y botón primario a ancho completo. Móvil: sin mosaico y sin descargar portadas. El formulario ocupa todo el ancho y la acción primaria queda dentro del primer viewport.

FORM: Pantalla partida con mosaico de portadas, elegida por el usuario en shape. Posición 1 de 2. seed: none (composición fijada por el usuario en shape; no hubo sorteo)

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
