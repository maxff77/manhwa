# Estrategia offline de la PWA

Spec del ticket [#9](https://github.com/maxff77/manhwa/issues/9). Qué funciona sin conexión, qué se descarga, dónde se guarda y cómo se sirve.

## Alcance

- **Con red**: todo.
- **Sin conexión**: lector de Capítulos descargados, Biblioteca, listas de Capítulos y páginas de Serie ya visitadas, y gestión de Descargas.
- **Solo con red**: catálogo y búsqueda.
- Ruta no cacheada sin conexión → página «Sin conexión» con accesos a la pantalla de Descargas (`/descargas`) y a la Biblioteca.
- Descargar exige sesión.

## Descarga y Precarga automática

**Descarga**: copia local de las Páginas de un Capítulo en el dispositivo. La unidad es el **Capítulo**, no la Serie. Es estado local del navegador: no hay tabla `Download` en el servidor ni estado «descargado» sincronizado entre dispositivos.

**Precarga automática**: Descarga iniciada por la app sin una petición explícita, con permiso del Usuario.

- Ajuste global, **apagado por defecto**; se ofrece en la primera Descarga manual.
- Solo en Wi-Fi. El ajuste y el tope están en la pantalla de Descargas y solo se muestran donde el dispositivo expone el tipo de red (`navigator.connection.type`, hoy Chrome en Android); donde no, la Precarga no se ofrece (#113).
- Alcance: Series con lectura reciente (las últimas abiertas), el **próximo Capítulo no leído**, uno por Serie; al abrir la app o al terminar un Capítulo.
- Tope de bytes para automáticas: **1 GB** por defecto (500 MB / 1 GB / 2 GB ajustable).
- Lo automático es evictable; lo manual nunca se borra sin confirmación.

## UI y cola

- **Descargar solo se hace desde la página de la Serie**, con el modo de **Selección**: botón «Seleccionar» (o pulsación larga en móvil), casillas por Capítulo, atajos «Todos», «Los que no he leído», «Del Capítulo donde voy en adelante» y «Rango», y barra fija inferior con «Descargar (N)» y «Cancelar». Sin sesión no aparece «Seleccionar».
- La Selección se guarda por número de Capítulo, no por posición: «Rango» no depende del orden ni de la agrupación por mes.
- Los Capítulos con Descarga manual lista salen marcados e inactivos y no cuentan en el contador. Una Precarga automática lista sigue seleccionable y cuenta; al descargarla pasa a Descarga manual.
- El estado por Capítulo en la Serie se lee del manifiesto local (IndexedDB), nunca de la Fuente. La barra muestra el avance total («Descargando N de M»).
- **El lector y el menú «⋮» del Capítulo no tienen acción ni marca de Descarga.** Siguen leyendo la copia local cache-first y reconciliando a `desactualizado`, que es lectura.
- **Pantalla de Descargas** (`/descargas`, #108): estática y precacheada, así que abre sin conexión aunque no se haya visitado. Una entrada por Serie, plegada, que se despliega en sus Capítulos en orden de lectura; toda la fila abre el lector. Las filas normales no nombran «Listo» ni «Manual»: solo las excepciones. Muestra tamaño por Capítulo, por Serie y total, «Reintentar» en los Capítulos con error y el ajuste de la Precarga. Vacío y fallo de lectura del dispositivo se distinguen.
- La Biblioteca conserva solo el resumen (número de Capítulos y espacio), que lleva a la pantalla.
- **Borrar existe solo en la pantalla de Descargas**: de uno en uno (menú «⋮» de la fila) o «Borrar todo de esta Serie», con confirmación si hay alguna Descarga manual; una automática se borra sin preguntar. Un Capítulo pendiente, interrumpido o en curso ofrece «Cancelar» en ese menú. Cancelar no pide confirmación si no hay nada que perder (en curso desde cero, o en la Cola sin haber empezado) ni si queda una copia legible, que se conserva; una manual interrumpida o retomada sobre Páginas ya guardadas sí la pide (#111). Antes de borrar o cancelar se cortan sus peticiones y sale de la Cola, así que nada vuelve a escribirlo (#110).
- **Portadas** (#112): se guardan en Cache Storage (`offline-covers`) con la primera Descarga de la Serie y se borran con la última y en la purga. Las Descargas anteriores la obtienen al abrir la app con red; sin ella se muestra la inicial de la Serie.
- **Continuar** (#112): cada Serie ofrece «Continuar · Cap. N»: el primer Capítulo descargado no Leído; si todos lo están o no se sabe, el primero descargado desde el Progreso, o el primero descargado. Manda el Progreso pendiente de enviar sobre el último conocido (`localStorage`, `manhwa-progress-seen`), que se purga con las Descargas.
- **Leídos sin conexión**: el dispositivo guarda una copia (`localStorage`, `manhwa-read`) de los Leídos de las Series descargadas, tomada la última vez con red. Se purga con las Descargas.
- Estados: `pendiente`, `descargando (n/m)`, `listo`, `desactualizado`, `error`. Un `pendiente` o `descargando` sin descarga viva se muestra «Interrumpido».
- **Salida de cada estado** (#111): pendiente o interrumpido, «Reanudar» o «Cancelar»; descargando, «Cancelar»; desactualizado, «Actualizar»; error, «Reintentar». Al actualizar, la copia anterior sigue legible y no se toca hasta tener entera la nueva.
- **Causa del fallo** (#111): el registro guarda si falló la red, la Fuente o el espacio, y la fila y el aviso lo dicen. Los registros antiguos sin causa muestran «Error» a secas. Sin espacio, el estado en la Serie enlaza a `/descargas`, que explica cómo liberar espacio.
- **Cola de descarga** persistida en su propia base IndexedDB (separada de la de Descargas); un Capítulo a la vez, en orden de lectura, 4 imágenes en paralelo. Se retoma sola al abrir la app con un aviso visible.
- Un fallo deja en `error` solo a ese Capítulo y la cola sigue; al terminar se avisa de cuántos fallaron. Si falla la petición del manifiesto, el Capítulo también queda en `error`, con «Reintentar». «Cancelar» detiene lo que no ha empezado y conserva lo descargado; el Capítulo en curso termina.
- Al retomar la cola guardada, una entrada se conserva ante 5xx, 408 o 429 al pedir el manifiesto, y se saca ante cualquier otro 4xx. En una descarga lanzada desde la Serie, cualquier respuesta no OK cuenta como fallo.
- La Precarga automática no corre mientras haya cola manual pendiente; se comprueba una sola vez al abrir la app.
- La Cola es de la app, no de la página de la Serie (#107): sigue al navegar, admite Capítulos de varias Series y «Cancelar» la vacía entera. La Selección, la pantalla de Descargas y el resumen leen un estado común del dispositivo que avanza en vivo.
- **Aviso global** (#109): «Descargando N de M» con barra y «Cancelar» abajo en todas las pantallas salvo el lector. Donde está la barra de selección, el avance lo da esa barra; si la Cola es de otras Series, con «Cancelar descarga».
- La cola corre con la app abierta: Background Sync no existe en iOS ni Firefox.

## Cuota y evicción

Cache Storage e IndexedDB comparten la cuota del origen. Cifras verificadas el 2026-11-14:

| Navegador | Cuota |
|---|---|
| Chrome/Chromium | 60 % del disco por origen; 80 % global |
| Safari macOS/iOS | 60 % del disco por origen; 80 % global |
| Firefox | 10 % del disco o 10 GiB (best-effort), por grupo de sitios |

- `navigator.storage.estimate().quota` **no es fiable en Chrome**: devuelve `usage + 10 GiB` artificial. Los topes se imponen en la app y se captura `QuotaExceededError`.
- `navigator.storage.persist()` se pide en la primera Descarga. Chrome y Safari deciden por heurística sin preguntar; Firefox pregunta. En Safari **no** evita el borrado ITP.
- **iOS**: sin instalar en la pantalla de inicio, WebKit borra el almacenamiento escribible por script tras 7 días sin uso. La app avisa con instrucciones y muestra un aviso persistente en Descargas mientras no esté instalada.
- **Aviso de espacio**: la barra de Selección estima el peso con el máximo conocido por Capítulo (7,8 MiB) y avisa si supera el espacio libre (cuota menos uso). Nunca bloquea «Descargar» y, si el dispositivo no reporta espacio, no aparece. Como `quota` no es fiable en Chrome, allí casi nunca saltará.
- **Cuota llena**: antes de descargar se comprueba el espacio con el tope propio; si no cabe, se evictan automáticas no leídas empezando por la más antigua. Si aun así no cabe, se rechaza con mensaje claro y botón a Descargas. Nunca se borra una Descarga manual sin confirmación.

## Transporte de imágenes

Las imágenes de Olympus no envían cabeceras CORS. Una descarga directa sería una respuesta **opaca**, y los navegadores le cobran padding de cuota por respuesta (Chrome: 0–14.431 KiB, media ~7 MiB por imagen). Un Capítulo de 80 imágenes costaría ~560 MiB de cuota para ~14 MiB reales.

Por eso **las Descargas usan un proxy propio de solo streaming**:

- `GET /api/offline/pages/<pageId>` valida el `pageId` contra la DB, resuelve `sourceUrl` y reenvía los bytes. No acepta URLs como parámetro (no es un proxy abierto) y no cachea en servidor.
- La respuesta es del mismo origen: el service worker la guarda como 200 normal, con su tamaño real y sin padding.
- La **lectura online** pasa por su propio proxy de streaming, `/api/pages/<pageId>` (`docs/specs/image-pipeline.md`). El proxy de Descargas (`/api/offline/pages/<pageId>`) solo atiende Descargas y exige sesión.
- Clave de Cache Storage: `/api/offline/pages/<pageId>`, estable por Página. Un cambio futuro del modo de servido (caché R2) no invalida lo descargado.
- Un Capítulo descargado se sirve **cache-first incluso online**; la revalidación decide si quedó desactualizado.

## Service worker y metadata

- **Serwist 9.5.x** (línea mantenida a 2026-11-14): `@serwist/next` con webpack, `@serwist/turbopack` si Next 16 usa Turbopack.
- Las rutas internas del service worker llevan prefijo `~`: `/~offline` (página «Sin conexión») y `/~reader` (shell del lector). El prefijo marca que el SW las precachea y las sirve como fallback; el Usuario no las navega directamente.
- El service worker **no responde ninguna petición de otro origen**: ni regla propia ni las del `defaultCache` de Serwist. Medido (#32): `respondWith(fetch(request))` sobre un `<img>` no-cors de otro origen falla con `net::ERR_FAILED` y la petición nunca sale, lo que rompía el hotlink que entonces usaban portadas y Páginas. Desde #59 las imágenes salen de nuestro origen (`image-pipeline.md`); la regla sigue valiendo para cualquier otro origen.
- Estrategias:
  - app shell y pantalla de Descargas: precache;
  - Páginas descargadas: cache-first;
  - Biblioteca, listas de Capítulos y páginas de Serie: stale-while-revalidate;
  - inicio (`/`), catálogo y búsqueda (`/catalogo`): network-only, sin fallback;
  - navegación no cacheada: página offline.

## Revalidación y caducidad

- **Sin TTL**: una Descarga no expira.
- Al abrir un Capítulo descargado con red, se revalida el manifiesto (número y URLs de Páginas). Si cambió, el Capítulo pasa a `desactualizado` y se ofrece «volver a descargar»; hasta entonces se sirve la copia local.
- La revalidación ocurre solo al abrir el Capítulo en el lector. La Serie lee el manifiesto local, así que puede seguir mostrando «Descargado» hasta entonces.
- Si la Fuente borró el Capítulo, la copia sigue legible hasta que el Usuario la borre.

## Progreso sin conexión

- La posición de lectura se guarda en IndexedDB y se sincroniza al recuperar red, al abrir la app y al volver a ella; sin depender de Background Sync.
- Conflicto: última escritura gana, con timestamp del servidor al recibir la sincronización.
- **Sesión rechazada** (401) con la sesión local aún vigente por fecha → cuenta revocada o borrada: se purgan las Descargas y la Cola de descarga, y se pide login. El cliente guarda el `expiresAt` de la sesión para distinguir caducidad de revocación.
- **Sesión caducada por tiempo** → se conservan las Descargas y se pide login al reconectar.
- **Cierre de sesión explícito y borrado de la cuenta** → se purgan las Descargas, la cola de Progreso pendiente y la Cola de descarga; lo que se estaba descargando en esa pestaña se detiene. Un borrado rechazado (p. ej. contraseña incorrecta) no toca el dispositivo.

## Límites medidos (2026-11-14)

- Capítulos reales de Olympus: **18–80 imágenes**, 1,4–7,8 MiB (media 80–178 KiB/imagen, máx. 696 KiB).
- Payload por Capítulo: ~1–14 MiB.
- Cache Storage no tiene límite documentado por entrada; el límite práctico es la cuota del origen.

## Fuera de alcance

- Descargar una Serie como unidad atómica: «Todos» en la Selección solo encola sus Capítulos.
- Borrar varios Capítulos a la vez en Descargas.
- Catálogo y búsqueda offline.
- Registro de Descargas en el servidor y estado entre dispositivos.
- Background Sync más allá de Chrome.

## Riesgos abiertos

- Los proxies de imágenes (Descargas, Páginas y portadas) exponen la IP del VPS a Olympus y consumen su ancho de banda. Verificado: las imágenes responden 200 sin Referer y con UA de bot, pero el anti-bot de las páginas no garantiza el futuro del CDN.
- En iOS, la supervivencia de las Descargas depende de que el Usuario instale la app; el aviso puede ignorarse.
- La evicción de automáticas puede borrar una precarga que el Usuario esperaba leer; se mitiga priorizando las no leídas y avisando en Descargas.

## Checklist de implementación

- [ ] App shell precacheado y página offline para rutas no cacheadas.
- [ ] `GET /api/offline/pages/<pageId>` valida el id, resuelve `sourceUrl`, hace streaming y no acepta URLs.
- [ ] Descarga de un Capítulo: N imágenes, 4 en paralelo, progreso n/m, estado en IndexedDB.
- [ ] Selección en la Serie con atajos, Rango por número de Capítulo y cola de descarga persistente que se retoma sola.
- [ ] Lector y menú «⋮» sin acción ni marca de Descarga.
- [ ] Cache Storage con clave por `pageId`; servido cache-first.
- [ ] Revalidación del manifiesto al abrir con red; estado `desactualizado`.
- [ ] Cuota: aviso iOS sin instalar, uso visible, evicción de automáticas, rechazo claro.
- [ ] Progreso offline: cola en IndexedDB, sincronización en `online`/`visibilitychange`/arranque; 401 con sesión vigente purga Descargas.
- [ ] Cierre de sesión explícito purga Descargas.
- [ ] Precarga automática opt-in, Wi-Fi, próximo Capítulo no leído de Series recientes, tope 1 GB.
