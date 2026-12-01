---
title: El flujo Reticle de follow agrega un paso de navegación inicial con timeout ancho porque el dev server compila en la primera carga
author: Richard
date: 2026-12-01
branch: design/theme-uber
cost: { minutes: 328, tokens: 78204334 }
id: l-530da4cb
scope: repo
status: active
src: agent
touches:
  - "src/app/api/series/[slug]/follow/route.ts"
  - src/app/biblioteca/page.tsx
  - "src/app/series/[slug]/page.tsx"
  - src/components/follow-button.tsx
  - src/components/site-header.tsx
  - tests/follow.spec.ts
  - tests/support/db.ts
  - ".reticle/flows/manhwa-927de0d9/drive-a-signed-in-usuario-follows-a-serie-from-its-pag.json"
  - ".reticle/intent/drive-a-signed-in-usuario-follows-a-seri/intent.json"
  - ".reticle/intent/follow/intent.json"
---

## Decided
El flujo guardado `drive-a-signed-in-usuario-follows-a-serie-from-its-pag` lleva ahora un paso 0 `reticle_navigate` con `timeoutMs: 120000` y expect sobre `seguir-serie` antes del primer clic. Sin él, el replay perdía la sesión al recargar `startPath` porque el dev server de Next tarda más de 5 s en compilar la página en la primera petición tras un cambio.
Al commitear evidencia de un drive, el índice general de intents lleva SOLO las entradas cuyo registro por sujeto entra en el mismo commit. El daemon acumula en el índice entradas de sesiones anteriores que siguen sin commitear; commitearlas dejaría el índice apuntando a registros que no existen en el repo.

Se revirtió el archivo de intents del sujeto «unsorted» a HEAD porque su único cambio era una entrada de #39 («Continúa leyendo»), ajena a este trabajo, y se sacó esa entrada del índice. Mismo criterio para la entrada de #41 («marcar anteriores como leídos») del sujeto series.
Entrevista con el usuario (2026-12-02) sobre la Biblioteca tipo Crunchylists. El concepto ya existía en el glosario como Colección; lo que faltaba era API, UI y spec.
- Privadas por defecto, compartibles por un enlace con identificador opaco que se vacía al desactivar: reactivar da otro, nunca el anterior, para que un enlace filtrado no resucite.
- La vista pública muestra «Capítulo N» del Progreso del dueño, sin Página ni marcas de Leído y sin identificar al dueño. Render por petición: una respuesta con datos de un Usuario no debe quedar en caché compartida.
- No hay «guardados» ni «favoritos» como concepto del sistema: quien quiera esa lista crea una Colección llamada así. Añadir a una Colección no crea Seguimiento.
- Arrastre con @dnd-kit (única dependencia nueva), optimista CON aviso al fallar: aquí el fallo importa porque el Usuario cree que su orden quedó guardado. Se aparta del criterio ponytail de silenciar el error que usan el botón de Seguir y el menú de Capítulo.
- Topes 20 Colecciones / 100 Series, 409 con motivo. Nombre único comparando exacto, sin normalizar: «Isekai» e «isekai» son distintas.
- Añadir y quitar una Serie suelta van por rutas propias; el PATCH de pertenencia completa queda solo para el orden tras arrastrar. Corrige el contrato de v1, que solo tenía PATCH.

## Tried and ruled out
- Dejar el flujo sin paso de espera: el replay reportaba `unverifiable` con «no page was connected after 5051ms».
- Aumentar solo el timeout del primer `reticle_act`: el presupuesto de resolución del ancla es una constante aparte (`ANCHOR_SETTLE_BUDGET_MS`) y no se estira con `timeoutMs`.
- Commitear el archivo de intents tal como lo dejó el daemon: metía en el repo una prueba de otra sesión sin su contexto ni su flujo.
- Dejar la entrada en el índice y commitear solo el índice: el índice referenciaba un id sin registro (verificado con un script que cruza índice contra todos los intent.json).
- Borrar los flujos auto-guardados que eran subconjuntos de un viaje ya commiteado sin borrar también sus intents: quedaban registros huérfanos en tres archivos y un directorio de intent sin flujo.
- Marcador «Serie no disponible» con la cascada actual: imposible, la fila de pertenencia muere con la Serie. Elegido borrado lógico en Series, llenado SOLO por la fusión de duplicados de la migración de identidad; sin job de ausencias de la Fuente, que exigiría decidir cuántas pasadas sin verla antes de marcarla.
- Botones subir/bajar en vez de arrastre: el usuario eligió arrastre; el sensor de teclado de @dnd-kit cubre el camino accesible sin segunda UI.
- Todo en un ticket: cinco cortes verticales con bloqueos nativos, porque borrado lógico + CRUD + página + arrastre + vista pública no cabe en una sesión.

## Watch out
- El mismo patrón aplica a cualquier flujo cuyo `startPath` apunte a una página que el dev server aún no ha compilado tras un cambio: agregar un `reticle_navigate` con expect y timeout ancho como paso 0.
- Los flujos del lector ya usan este patrón desde #43 (ver learning `2026-11-27-los-flujos-guardados-de-la-home-richard.md`).

In the code:
- .reticle/flows/manhwa-927de0d9/drive-a-signed-in-usuario-follows-a-serie-from-its-pag.json: paso 0 `reticle_navigate` con `timeoutMs: 120000`.
- Un `git checkout --` sobre un archivo de intents no descarta un enfoque: descarta estado que escribió el daemon. Lo que sí hay que conservar es el criterio de qué entra en el commit.
- Tras borrar un flujo hay que barrer el índice, los registros inline por sujeto Y el bloque `flow:` del directorio propio del flujo: el grep por nombre corto (los primeros 36 caracteres) encuentra referencias que el id completo no.
- Comprobación barata antes de commitear: cruzar cada id del índice contra la unión de las claves `intents` de todos los intent.json; la lista de faltantes debe quedar vacía.

- .reticle/intent/index.json, .reticle/intent/series/intent.json, .reticle/intent/unsorted/intent.json.
- Ids descartados por ser de sesiones previas sin registro commiteado: inline:the-contin-a-leyendo-card-shows-the-progress-cha-ae264b37 (#39), inline:un-usuario-con-sesi-n-marca-anteriores-como-le-d-2f89ef7a (#41).
- Commit d8c933b: índice con 61 entradas, 0 sin registro commiteado.
- El Progreso del dueño en la vista pública es exposición deliberada de hábitos de lectura, aceptada por el usuario y acotada a «Capítulo N».
- Las Series marcadas se excluyen también de «Continúa leyendo» y de los Seguimientos: si no, la home enlaza a un lector que responde 404.

- docs/specs/collections.md (spec nuevo), docs/specs/v1.md línea del contrato de Colecciones corregida.
- Tickets #44–#48, sub-issues de #31 con dependencias nativas; frontera #44 y #45 en paralelo.
- Commits dd7d928 y b7a995f en design/theme-uber.
