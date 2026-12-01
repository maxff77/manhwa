# Colecciones

Spec del ticket [#31](https://github.com/maxff77/manhwa/issues/31). Cómo un Usuario organiza Series en listas con nombre, cómo las edita y cómo comparte una por enlace.

Decidido en entrevista el 2026-12-02. El término del dominio es **Colección** (`GLOSSARY.md`); «playlist», «lista de reproducción» y «favorito» quedan fuera.

## Alcance

- **Entra**: crear, renombrar y borrar Colecciones; añadir, quitar y reordenar Series; Biblioteca con dos secciones (Colecciones y Seguimientos); compartir una Colección por enlace público de solo lectura; borrado lógico de Series para que un hueco sobreviva en la lista.
- **No entra**: descripción de la Colección, portada propia, Colecciones colaborativas, descubrir Colecciones ajenas, moderación de listas, importación/exportación, «Guardados» o «favoritos» como concepto aparte.
- Una Colección **no implica Seguimiento**: añadirla no crea `Follow` ni activa Alertas. Los dos conceptos siguen separados (`v1.md`).
- No hay concepto de «guardados»: quien quiera esa lista crea una Colección llamada así.
- Las mutaciones exigen sesión y red. Sin cola offline (`offline-pwa.md`).

## Modelo

Una Colección es privada por defecto. Solo su dueño la ve y la edita hasta que activa el enlace.

```prisma
model Series {
  // ...campos existentes...
  /// Serie retirada del Catálogo. Conserva Capítulos, Progreso y pertenencia a
  /// Colecciones; ninguna vista pública la ofrece.
  deletedAt DateTime?
}

model Collection {
  id        String   @id @default(cuid())
  userId    String
  name      String
  /// Identificador opaco del enlace público. Null = privada. Se genera al
  /// activar y se vacía al desactivar: reactivar da otro, nunca el anterior.
  shareId   String?  @unique
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  user   User               @relation(fields: [userId], references: [id], onDelete: Cascade)
  series CollectionSeries[]

  @@unique([userId, name])
  @@map("collections")
}
```

`CollectionSeries` no cambia: `(collectionId, seriesId)` como clave, `position` única por Colección, cascada desde Colección y desde Serie.

- **Nombre**: 1–60 caracteres, tal cual lo escribe el Usuario. Único por Usuario comparando exacto: «Isekai» e «isekai» son dos Colecciones distintas. Vacío o solo espacios → `400`. No se recorta ni se normaliza.
- **Topes**: 20 Colecciones por Usuario, 100 Series por Colección. Al alcanzarlos el servidor responde `409` con el motivo y la UI lo muestra donde ocurrió.
- **`shareId`**: aleatorio, opaco, no derivado del id interno ni del nombre. Desactivar el enlace lo vacía; volver a activarlo genera uno nuevo, así un enlace filtrado no resucita.
- **Sin descripción**: el criterio de la lista vive en su nombre.

### Borrado lógico de Series

Hoy la migración de identidad borra Series de verdad y la cascada se lleva la pertenencia a Colecciones. Para que el hueco sobreviva:

- `Series.deletedAt` se marca **solo** donde hoy se borra: la fusión de duplicados de `catalog:migrate-identity`. El backfill diario no borra Series (hace upsert), así que no cambia. No hay job que marque ausencias de la Fuente en este alcance.
- Una Serie marcada **conserva** Capítulos, Páginas, Seguimientos, Progreso y marcas de Leído. Nada se destruye: si vuelve, todo reaparece.
- Se excluye de: Catálogo, Búsqueda, página de Serie (`404`), «Continúa leyendo» y la sección Seguimientos de la Biblioteca. Es una condición `deletedAt IS NULL` en consultas que ya existen.
- En la Colección del dueño ocupa un hueco «Serie no disponible» **en su posición**, participa en el orden y se puede arrastrar o quitar.
- En la vista pública el hueco se oculta.

## API

Todas exigen sesión validada en el servidor. Sin sesión → `401` JSON. Mutar una Colección de otro Usuario → `404` en todos los métodos, igual que si no existiera: no revela que ese id existe.

| Método y ruta | Cuerpo | Efecto |
|---|---|---|
| `POST /api/collections` | `{ name }` | Crea una Colección vacía. `201` con `{ id, name }`. |
| `PATCH /api/collections/<id>` | `{ name?, seriesIds?, shared? }` | Renombra, reemplaza la pertenencia ordenada y/o activa/desactiva el enlace. `200` con `{ id, name, shareId }`. |
| `DELETE /api/collections/<id>` | — | Borra la Colección y su pertenencia. Las Series no se tocan. `204`. |
| `POST /api/collections/<id>/series/<seriesId>` | — | Añade la Serie al final. Idempotente. `204`. |
| `DELETE /api/collections/<id>/series/<seriesId>` | — | Quita la Serie y compacta posiciones. Idempotente. `204`. |

- **Añadir y quitar van por rutas propias**, no por el PATCH: cada acción del Dropdown es una petición pequeña y no reescribe las 100 Series para añadir una.
- **`seriesIds` reemplaza la pertenencia completa**, incluidos los ids de Series marcadas como no disponibles: son filas reales con `seriesId` válido. Omitir uno lo quita de la Colección. Se usa solo para el orden tras arrastrar.
- **Última escritura gana**: sin versión ni comparación. Dos pestañas que reordenan a la vez: la última que guarda pisa a la otra. Mismo criterio que Progreso (`v1.md`).
- **Duplicado al añadir**: `204` sin cambiar nada, ni posición ni fecha. No mueve la Serie al final.
- **Posiciones densas**: al quitar, las siguientes se renumeran `1..N` en la misma transacción. `@@unique([collectionId, position])` se respeta siempre.
- **Errores**: nombre vacío o >60 → `400`; nombre repetido → `409`; tope alcanzado → `409`; Serie inexistente → `404`; `seriesIds` con ids ajenos a la Colección o incompleto respecto a lo que se quiere conservar → se aplica lo enviado (el contrato es reemplazo).
- **Lectura**: no hay endpoint de lectura de Colecciones. La Biblioteca y la página de la Colección consultan Prisma en el servidor, igual que el resto de la Biblioteca (`v1.md`). La búsqueda dentro de la Colección reutiliza `GET /api/series?q=`.

## Biblioteca

`/biblioteca` pasa a dos secciones, en este orden:

1. **Colecciones** — siempre visible, aunque no haya ninguna. Rejilla de tarjetas: mosaico 2×2 con las portadas de las primeras cuatro Series en el orden curado, el nombre y «N Series». Una Colección vacía muestra un marcador neutro. Orden por `createdAt` descendente, igual que los Seguimientos. Botón «Nueva Colección» que abre un campo inline para el nombre; al confirmar crea la Colección vacía y navega a su página. Sin Colecciones, el estado vacío ofrece «Crear tu primera Colección».
2. **Seguimientos** — la rejilla actual, sin cambios, con su estado vacío («Explorar el Catálogo»). Excluye las Series marcadas como no disponibles.

El recuento «N Series» cuenta **solo las visibles** (sin huecos) en la tarjeta y en la vista pública. La página privada es la única que muestra los huecos, y ahí el recuento puede llevar «+1 no disponible» aparte.

Sin sesión, la Biblioteca sigue invitando a Entrar como hoy.

## Página de la Colección

Ruta privada `/biblioteca/colecciones/<id>`, solo para el dueño.

- **Nombre**: TextField editable en la cabecera. Guarda al salir del campo o con Enter; Escape revierte. Un `400` o `409` se muestra bajo el campo y el nombre vuelve al guardado.
- **Buscador del Catálogo**: campo visible siempre, también con la Colección vacía («Añade Series para empezar»). Reutiliza `GET /api/series?q=`. Cada resultado lleva «Añadir», que la pone al final. Una a una, sin selección múltiple.
- **Lista ordenada**: cada fila lleva portada, título, «Capítulo N» del Progreso si lo hay, y «Quitar». Quitar una Serie no pide confirmación: es reversible añadiéndola otra vez.
- **Arrastre**: `@dnd-kit` (`core` + `sortable`). Sensor de ratón, táctil con pulsación larga y teclado (Espacio coge, flechas mueven, Espacio suelta), con anuncios para lector de pantalla. Sin botones subir/bajar: el sensor de teclado ya cubre el camino accesible que pide `DESIGN.md`.
- **Optimista con aviso**: al soltar, la lista se mueve al instante y se manda el orden completo por PATCH. Si falla, vuelve a su sitio y aparece un aviso corto en la página. Aquí el fallo importa: el Usuario cree que su orden quedó guardado.
- **Compartir**: interruptor «Compartir con enlace». Al activarlo aparece la URL completa en un InputGroup de solo lectura con sufijo «Copiar». Al desactivarlo el enlace muere; reactivarlo da una URL nueva.
- **Borrar**: AlertDialog de confirmación («¿Borrar «isekai»? Se quitan sus 12 Series de la lista; las Series siguen en el Catálogo»), el patrón que ya usa el menú de Capítulo.

## Añadir desde la página de Serie

Un Dropdown junto a «Seguir» lista las Colecciones del Usuario y ofrece «Crear nueva…» con un TextField inline en el propio Dropdown: al confirmar crea la Colección y añade la Serie actual en un solo gesto.

- Pulsar una Colección la añade (o la quita si ya estaba, marcada como «Ya está en isekai») y **el Dropdown sigue abierto**, para añadirla a otra sin reabrirlo. Cierra al pulsar fuera o con Escape.
- **Solo añade**: no ofrece seguir la Serie. Seguir sigue siendo su propio botón.
- El lector **no** lleva este control: mantiene su barra mínima. Añadir se hace desde la página de Serie o desde la Colección.

## Vista pública compartida

Ruta `/compartida/<shareId>`, fuera de `/biblioteca`. Pública, sin sesión.

- Muestra el nombre de la Colección, «N Series» (solo las visibles) y las Series en el orden curado, cada una con su portada, título y **«Capítulo N» del Progreso del dueño**. Ni Página, ni porcentaje, ni marcas de Leído.
- **No identifica al dueño**: ni @usuario ni nombre visible.
- Cada Serie enlaza a su página de Serie, que ya es pública. Ningún control de edición.
- Los huecos de Series no disponibles se ocultan.
- Barra normal de la app (Catálogo, Entrar, tema) para que quien llega pueda navegar.
- **Por petición, sin caché** (`force-dynamic`): el Progreso del dueño cambia mientras lee y una respuesta con datos de un Usuario no debe quedar en caché compartida.
- `shareId` inexistente o desactivado → `404`.

## Pruebas

Tres puntos, los mismos que ya usa el repo (`v1.md`): HTTP, navegador con Playwright y recorrido real con Reticle.

- **HTTP**: POST/PATCH/DELETE de Colecciones; POST/DELETE por Serie; topes 20/100 con `409`; nombre duplicado `409`; nombre vacío `400`; `404` sobre Colección ajena en los tres métodos; `401` sin sesión; orden tras reordenar y posiciones compactas al quitar; añadir duplicado idempotente; enlace activado, rotado al reactivar y revocado (`404`).
- **Navegador**: crear desde Biblioteca y desde el Dropdown de Serie; añadir por buscador y por Dropdown; quitar; arrastrar con `@dnd-kit` (ratón y teclado); renombrar inline con reversión al fallar; borrar con diálogo; `/compartida/<shareId>` con el Capítulo del dueño y sin controles; hueco «Serie no disponible» en su posición.
- **Reticle**: crear → añadir → reordenar → compartir → abrir el enlace público → borrar.
- **Cascada y borrado lógico**: borrar el Usuario borra sus Colecciones; marcar una Serie conserva su posición en la Colección y la oculta del Catálogo, la Búsqueda, «Continúa leyendo» y los Seguimientos.

Prior art: `tests/follow.spec.ts` (contrato HTTP + UI con sesión verificada en navegador), `tests/read.spec.ts` (mutaciones idempotentes y diálogo de confirmación), `tests/schema-cascade.spec.ts` (cascadas).

## Tickets

Cinco cortes verticales; cada uno atraviesa esquema, API, UI y tests, y es verificable por sí solo.

1. [#44 Borrado lógico de Series](https://github.com/maxff77/manhwa/issues/44) — `deletedAt`, la migración de identidad marca en vez de borrar, filtros en Catálogo, Búsqueda, página de Serie, «Continúa leyendo» y Seguimientos. Sin bloqueos.
2. [#45 CRUD de Colecciones y Biblioteca](https://github.com/maxff77/manhwa/issues/45) — API de Colecciones, topes, sección Colecciones con mosaico y creación vacía, Dropdown en la página de Serie. Sin bloqueos.
3. [#46 Página de la Colección](https://github.com/maxff77/manhwa/issues/46) — buscador para añadir, quitar, renombrar inline, borrar con diálogo, hueco «Serie no disponible». Bloqueado por #44 y #45.
4. [#47 Arrastre y orden](https://github.com/maxff77/manhwa/issues/47) — `@dnd-kit`, PATCH de orden optimista con aviso al fallar, compactación. Bloqueado por #46.
5. [#48 Compartir por enlace](https://github.com/maxff77/manhwa/issues/48) — `shareId`, interruptor con copia, `/compartida/<shareId>` con el Capítulo del dueño. Bloqueado por #46.

Los cinco son sub-issues de #31 con los bloqueos como dependencias nativas de GitHub: la frontera arranca en #44 y #45, que pueden trabajarse en paralelo.

## Fuera de alcance

- **Descripción y portada propia** de la Colección: el nombre basta en v1.
- **Colecciones públicas descubribles, colaborativas o con seguidores**: solo enlace de solo lectura.
- **«Guardados» del sistema**: se crea como cualquier Colección.
- **Job de ausencias de la Fuente**: `deletedAt` solo lo llena la migración de identidad. Detectar que Olympus retiró una Serie exige decidir cuántas pasadas sin verla antes de marcarla, para no ocultar Series por un fallo del anti-bot.
- **Detección de conflicto al reordenar**: última escritura gana, sin campo de versión.
- **Añadir desde el lector** y **selección múltiple** en el buscador de la Colección.

## Riesgos

- **Progreso del dueño en público**: quien tenga el enlace ve por qué Capítulo va el dueño, y se actualiza en vivo. Decidido explícitamente; el dato se limita a «Capítulo N» y la página no dice de quién es.
- **Enlace filtrado**: cualquiera con la URL ve la lista hasta que el dueño la desactiva. Reactivar da una URL nueva, así que apagar es una revocación real.
- **Borrado lógico parcial**: una Serie que Olympus retire del catálogo no se marca sola; el hueco solo aparece tras una fusión de duplicados. El marcador es correcto pero poco frecuente hasta que exista el job.
- **Arrastre en listas de 100**: el PATCH manda la pertenencia completa en cada soltado. Aceptado con el tope de 100; si molesta, migrar a un endpoint de movimiento por posición.
