# Pipeline de imágenes

Spec del ticket [#8](https://github.com/maxff77/manhwa/issues/8), actualizada por el padre [#59](https://github.com/maxff77/manhwa/issues/59) (#60, #61, #63). Cómo se sirven las Páginas y las portadas al navegador.

## Decisión

**Todas las imágenes salen de nuestro origen.** La lectura online ya no es hotlink: pasa por proxy de solo streaming. El navegador nunca habla con el CDN de la Fuente.

- Páginas del lector: `GET /api/pages/<pageId>` (#60). Pública, sin sesión.
- Portadas: `GET /api/covers/<slug>` (#61). Pública; la portada no tiene fila propia, se busca la Serie por slug.
- Descargas offline: `GET /api/offline/pages/<pageId>`, exige sesión; ver `docs/specs/offline-pwa.md`.

Los tres buscan **solo por id o slug**, nunca aceptan una URL como parámetro (no son un proxy abierto), reenvían el cuerpo del origen en streaming y no lo guardan ni lo bufferizan en el servidor. La caché larga es del navegador, y el service worker no intercepta `/api/pages/` ni `/api/covers/` (reglas `NetworkOnly` en `src/app/sw.ts`).

**Caché en R2: fallback diseñado, no construido.** Se activa si Olympus bloquea la IP del servidor o las respuestas del proxy. El diseño está abajo; el código se escribe cuando ocurra.

## Contrato con el lector

- La API de páginas devuelve una lista de `{ id, position, url }`; `url` es **opaca**: hoy es `/api/pages/<pageId>`, pero el lector no asume host, patrón ni expiración.
- CSP: `img-src 'self' data: blob:`. Ningún host de Olympus: si algo apunta al dominio original, el navegador lo bloquea. `tests/image-csp.spec.ts` afirma esa ausencia.
- El lector no consulta `Page.status`. Hoy todas las filas quedan `PENDING`: significa «no cacheada», no «no servible».

## Fallo de imagen

- Un reintento automático con cache-buster; después, placeholder local con botón «reintentar». No hay placeholders generados en el servidor.
- Cada `onerror` de imagen hace `navigator.sendBeacon` a un endpoint que solo escribe una línea de log estructurada (`pageId`, `chapterId`, `url`, timestamp). Sin tabla ni estado.
- La detección de un bloqueo de la Fuente es la tasa de errores en esos logs (y los 502 del proxy); el cambio a modo caché es una decisión manual del operador, nunca automática.

## Sincronización de páginas

En cada `getChapterPages` exitoso, el pipeline reemplaza el conjunto por posición:

- upsert por `@@unique([chapterId, position])` actualizando `sourceUrl`;
- borra las filas con posición mayor o igual a la nueva longitud.

Un fallo del adapter no toca la DB: el contrato nunca devuelve listas parciales.

### Publicidad al inicio y al final (#85, #86)

Una Página se marca `hidden` (se conserva en la base y el manifiesto no la entrega) por una de dos reglas:

- **Forma:** más ancha que alta en la posición 0 o 1.
- **Lista:** en las 2 primeras o 2 últimas posiciones, su huella visual se parece a una de `src/ingest/ad-list.ts`. La huella es un dHash de 256 bits (gris, 17×16) y el umbral es 20 bits distintos.

Dimensiones y huella se guardan, y la imagen solo se vuelve a descargar si cambia `sourceUrl`; la lista se compara en cada apertura. Si no se puede descargar o leer en 5 s, se muestra y queda como 0×0 sin huella, sin reintento (tampoco se compara luego con la lista). Las Páginas de los extremos guardadas sin huella antes de #86 se descargan una vez más; si falla, conservan sus medidas. La lista tiene 51 imágenes que el Usuario confirmó el 2026-12-24, entre ellas algunas de créditos y portada por nombre de archivo. Si se ocultaran todas, se muestran todas. `Progress.page` sigue siendo la `position`.

Umbral, medido el 2026-12-24: dos imágenes casi iguales de Capítulos distintos dieron 1; el anuncio de ejemplo contra 169 imágenes de extremos de otras Series, 99 o más, y contra las de Capítulos vecinos de su Serie, 96 o más. **Sin medir:** el mismo anuncio con otro número.

## Modo caché (fallback)

### Transición

Las URLs que ve el lector ya son de plataforma (`/api/pages/<id>`), así que activar la caché no cambia el contrato ni el cliente: solo cambia lo que hace el handler por dentro. Rollback = quitar el comportamiento de caché; no hay release de cliente en ninguna dirección.

### Servido

`GET /api/pages/<id>`:

- busca la `Page` **solo por id**; nunca acepta una URL como parámetro;
- `READY` → `302` a la URL pública del bucket R2 (dominio propio, sin URLs firmadas); la CSP tendría que sumar el dominio de R2 y verificar que los redirects se re-evalúen contra ella;
- no `READY` → read-through: descarga `sourceUrl`, devuelve los bytes y sube a R2 en paralelo; single-flight por `pageId`, semáforo de 8 descargas concurrentes por host de la Fuente, timeout por descarga.

### Claves de objeto

`pages/<pageId>/<primeros 8 hex de sha256(sourceUrl)>.<ext>`

- `ext` sale del `Content-Type`; se persisten `r2Key`, `mimeType` y `bytes`.
- Sin deduplicación de contenido: la deduplicación es el single-flight. Si un re-sync cambia la URL, cambia la clave y nunca se sirve la imagen vieja; el objeto huérfano lo barre el lifecycle.

### Estado y reintentos

Al activar el modo caché, `Page` gana `attempts Int @default(0)`, `lastError String?` y `lastAttemptAt DateTime?`.

- 3 fallos consecutivos → `ERROR`.
- Una petición nueva tras un cooldown de 10 minutos reintenta igual: `ERROR` es señal para operación («qué páginas están rotas hoy»), no lápida.
- Sin sweeper de fondo: el read-through reintenta solo cuando alguien lee.

### Eviction

Regla de lifecycle de R2: borrar objetos a los 90 días de creados. Cero código; la próxima lectura repuebla por read-through. El número de días se ajusta sin tocar código.

## Riesgos abiertos

- Si Olympus bloquea por IP del servidor, el proxy tampoco funciona (antes solo fallaba el servidor en las Descargas; ahora también en la lectura online). Se detecta con los 502 y los logs del endpoint; la caché en R2 no lo evita para lo que no esté ya cacheado.
- El proxy gasta ancho de banda del VPS en cada lectura online y expone su IP a Olympus en lugar de la del lector. Aceptado.
- Si la Fuente agrega URLs firmadas o expirables, el proxy falla hasta re-sincronizar el capítulo para refrescar `sourceUrl` (y con eso cambia la clave en modo caché).
- Las Descargas usan `/api/offline/pages/<pageId>` y se cachean por `pageId`, no por URL de origen. Ver `docs/specs/offline-pwa.md`.

## Checklist al activar la caché R2

- [ ] `READY` → 302 a R2; `PENDING` → read-through.
- [ ] 10 peticiones concurrentes a la misma Página → 1 sola descarga al origen.
- [ ] Re-sync con URL nueva → clave nueva; la vieja no se sirve.
- [ ] 3 fallos → `ERROR`; petición tras cooldown reintenta.
- [ ] CSP incluye `'self'` y el dominio de R2.
