---
title: "Los flujos guardados de la home sí se reproducen: el ancla debe ser estable y el paso debe crear su propio estado"
author: Richard
date: 2026-11-27
branch: design/theme-uber
cost: { minutes: 131, tokens: 34857161 }
id: l-1f6709cb
scope: repo
status: active
replaces: l-28f29e59
src: agent
touches:
  - ".reticle/flows/manhwa-927de0d9/home-tarjeta-serie-abre-la-serie.json"
  - src/app/page.tsx
  - ".reticle/intent/home-tarjeta-serie-abre-la-serie/intent.json"
  - ".reticle/intent/index.json"
  - ".reticle/flows/manhwa-927de0d9/home-filtro-generos-chip.json"
  - ".reticle/intent/home-filtro-generos-chip/intent.json"
  - ".reticle/flows/manhwa-927de0d9/home-busqueda-por-titulo.json"
  - ".reticle/flows/manhwa-927de0d9/home-busqueda-y-filtro-de-estado.json"
  - ".reticle/intent/home-busqueda-y-filtro-de-estado/intent.json"
  - ".reticle/intent/home-busqueda-por-titulo/intent.json"
---

## Decided
- La sincronización al visitar una Serie (`syncSeries`) sigue igual: pide `getSeries` + la lista completa cuando `chaptersSyncedAt` es nulo o tiene 10 minutos o más, y hace detalle + Capítulos + marca en UNA transacción. Un fallo del adapter se registra y se propaga sin tocar lo persistido; la página captura el `SourceError` y sirve lo previo.
- Cuando la Fuente cambia el segmento de URL de un Capítulo pero conserva su número, la fila se REIDENTIFICA en vez de borrarse: `Chapter` cuelga de `Progress` y `Comment` con cascada. Dos Capítulos con el mismo número en la pasada se deduplican por número antes del upsert.
- Los enlaces que un flujo va a pulsar llevan `data-testid` derivado de la identidad estable (slug de la Serie, externalId del Capítulo), nunca del nombre accesible: éste lleva el número de Capítulo y «hace N días», así que el ancla por rol deja de encontrar el elemento al día siguiente o coincide con varios carriles a la vez.
- **Corrige lo descartado el 2026-11-26:** `reticle_flow_replay` y `reticle_verify { action: "flows" }` SÍ verifican pasos que navegan a otra ruta. Lo que fallaba entonces no era el cambio de documento: eran anclas por nombre accesible (ambiguas o con datos vivos) y pestañas en segundo plano. Con ancla `testid` y una pestaña en primer plano, el flujo de la tarjeta de Serie devuelve `pass`.
- El orden por relevancia (exacto > prefijo > resto) se prueba en las dos superficies que lo aplican, porque el endpoint y la home construyen su ORDER BY por separado: el test HTTP pasaba mientras la página ordenaba por último Capítulo.
- La rejilla de la home ordena por relevancia con términos y por último Capítulo sin ellos, porque search.md §Orden y catalog.md §Orden piden órdenes distintos según el modo.
- El recuento dice «las N más relevantes» al buscar, porque antes decía «con Capítulo más reciente» también en modo búsqueda y ese texto era falso.
- El estado vacío separa Búsqueda de Filtro, porque sugerir «prueba con otro género» tras buscar sin resultados manda al visitante a un control que no causó el vacío.

## Tried and ruled out
- Anclar por nombre accesible con contador vivo: `replayability: data_bound`, y al día siguiente el nombre ya no existe («hace 23 horas» → «ayer»). Reemplazado por `data-testid=serie-<slug>`.
- Guardar un flujo cuyo primer paso es un Enter sin escribir la consulta: se reproduce sobre una home limpia y nunca llega a su propio `expect`. El paso que crea el estado (el `fill`) tiene que estar dentro del flujo.
- Reproducir con la pestaña en segundo plano: el veredicto sale `unknown` («this tab is throttled and has not rendered»), no `no`. Hay que traer la ventana al frente; abrir otra pestaña con `reticle open` la deja en primer plano un rato.
- `parallel: N` en `reticle_verify`: los leases expiraban antes de correr y los 5 flujos salían `fail` sin haberse ejecutado. En sesión compartida, navegando a `/` antes, pasan.
- Fixtures hardcodeadas en el registry para el adapter falso: acoplan producción a datos de demo. El arnés pasa los datos por variable de entorno apuntando a un JSON.
- Borrar el Capítulo cuyo número ocupa otro externalId: la cascada se lleva Progreso y Comentarios.
- Un único ORDER BY fijo en el helper de carga: descartado porque obligaba a duplicar toda la consulta LATERAL solo para cambiar el orden. Ahora el orden entra como argumento.
- Cubrir el orden de la UI con el test de la API: descartado porque ese test nunca renderiza la página; el fallo se vio leyendo el diff contra el spec.

## Watch out
- Un `pass` en sesión compartida puede apoyarse en el estado que dejó el flujo anterior. Navegar a `startPath` antes de cada tanda; si un flujo pasa sólo después de conducirlo a mano, el flujo está incompleto.
- El umbral de sincronización es `>= 10 min`; el spec dice «más de 10 minutos». Exactamente 10 minutos re-sincroniza.
- Un veredicto `yes` sobre una ruta que responde 404 prueba la navegación, no que la página destino renderice.
- El test del orden afirma posiciones, no presencia: presence pasa con cualquier orden. Hacen falta tres Series; con dos no se distingue prefijo de coincidencia interna.
- El escape de `%`, `_` y `\` está duplicado en el endpoint y en la home (también el patrón de prefijo del ORDER BY) porque son dos sitios; extraerlo ahora añade indirección sin ahorro. Con un tercer sitio, extraerlo.
- La home ignora los estados inválidos de la URL en vez de responder 400 como el endpoint, porque una página no tiene cuerpo de error JSON; qué renderizar ante eso queda pendiente de producto.

In the code:
- src/ingest/catalog.ts (`syncSeries`, `SYNC_TTL_MS = 10 * 60_000`)
- src/app/page.tsx (`data-testid={`serie-${serie.slug}`}` en `SeriesItem`)
- src/app/series/[slug]/page.tsx (`data-testid={`capitulo-${chapter.externalId}`}`)
- .reticle/flows/manhwa-927de0d9/home-tarjeta-serie-abre-la-serie.json (ancla `{ kind: "testid", value: "serie-el-dios-demonio" }`)
- El campo del ancla testid es `value`, no `testid`; editar el JSON a mano con `testid` da `flow_parse_failed`.
- src/app/page.tsx (`loadSeries(where, limit, orderBy)`, rama `filtering`, `Results`)
- tests/home.spec.ts («la rejilla de búsqueda ordena por relevancia: exacto, prefijo y luego el resto»)
- Specs: docs/specs/search.md §Orden, docs/specs/catalog.md §Orden
