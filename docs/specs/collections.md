# Colecciones

Spec del ticket [#31](https://github.com/maxff77/manhwa/issues/31). Cómo un Usuario organiza Series en listas con nombre, cómo las edita y cómo comparte una por enlace.

Decidido en entrevista el 2026-12-02. El término del dominio es **Colección** (`GLOSSARY.md`); «playlist», «lista de reproducción» y «favorito» quedan fuera. La interfaz se rediseñó en [#49](https://github.com/maxff77/manhwa/issues/49) (2026-12-06): vitrina «Una Serie por pantalla», modo «Editar», mini-mazo y panel en la Serie; la API y el modelo no cambiaron.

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

- **Añadir y quitar van por rutas propias**, no por el PATCH: cada casilla del panel de la Serie es una petición pequeña y no reescribe las 100 Series para añadir una.
- **`seriesIds` reemplaza la pertenencia completa**, incluidos los ids de Series marcadas como no disponibles: son filas reales con `seriesId` válido. Omitir uno lo quita de la Colección. Se usa para el orden tras arrastrar y para «Deshacer» al quitar (#49).
- **Última escritura gana**: sin versión ni comparación. Dos pestañas que reordenan a la vez: la última que guarda pisa a la otra. Mismo criterio que Progreso (`v1.md`).
- **Duplicado al añadir**: `204` sin cambiar nada, ni posición ni fecha. No mueve la Serie al final.
- **Posiciones densas**: al quitar, las siguientes se renumeran `1..N` en la misma transacción. `@@unique([collectionId, position])` se respeta siempre.
- **Errores**: nombre vacío o >60 → `400`; nombre repetido → `409`; tope alcanzado → `409`; Serie inexistente → `404`; `seriesIds` con ids ajenos a la Colección o incompleto respecto a lo que se quiere conservar → se aplica lo enviado (el contrato es reemplazo).
- **Lectura**: no hay endpoint de lectura de Colecciones. La Biblioteca y la página de la Colección consultan Prisma en el servidor, igual que el resto de la Biblioteca (`v1.md`). La búsqueda dentro de la Colección reutiliza `GET /api/series?q=`.

## Biblioteca

`/biblioteca` pasa a dos secciones, en este orden:

1. **Colecciones** — siempre visible, aunque no haya ninguna. Rejilla de tarjetas con la misma proporción 2:3 y la misma rejilla que Seguimientos. Cada tarjeta es un **mini-mazo**: la portada de la primera Serie visible delante y hasta dos más asomando detrás, desplazadas arriba a la derecha y sin giros; debajo, el nombre (2 líneas reservadas) y «N Series». Con una sola portada no hay capas detrás; una Colección vacía es un contorno neutro con «Vacía». Orden por `createdAt` descendente, igual que los Seguimientos. La primera celda de la rejilla es la tarjeta «Nueva Colección»: abre un diálogo (`Modal`) con el campo del nombre y sus errores (nombre repetido, tope de 20); al crear navega a la Colección en modo «Editar» con el foco en el buscador. Sin Colecciones, el estado vacío ofrece «Crear tu primera Colección» con un mini-mazo fantasma.
2. **Seguimientos** — la rejilla actual, sin cambios, con su estado vacío («Explorar el Catálogo»). Excluye las Series marcadas como no disponibles.

El recuento «N Series» cuenta **solo las visibles** (sin huecos) en la tarjeta y en la vista pública. La página privada es la única que muestra los huecos, y ahí el recuento puede llevar «+1 no disponible» aparte.

Sin sesión, la Biblioteca sigue invitando a Entrar como hoy.

## Página de la Colección

Ruta privada `/biblioteca/colecciones/<id>`, solo para el dueño. Tiene dos modos y el modo vive en la URL.

### Vitrina (por defecto)

- **La misma vitrina que recibe el enlace** (ver «Vista pública compartida»), más los huecos y la barra del dueño. Lo que ve el dueño es lo que recibe su amigo.
- **Barra del dueño**: «Compartir» y «Editar». El recuento de la cabecera separa «+k no disponible(s)».
- **Hueco**: una tarjeta neutra «Serie no disponible», sin enlace, en su posición y con su número.
- **Vacía**: en lugar del mazo, «Añadir Series», que entra en «Editar» con el foco en el buscador.
- **Compartir**: un panel (`Popover`) con el interruptor «Compartir con enlace». Al activarlo aparece la URL completa en un InputGroup de solo lectura con «Copiar», que confirma con «Copiado» unos 2 s; si el navegador niega el portapapeles, un aviso pide copiarlo a mano desde el campo. Si el navegador ofrece el menú de compartir nativo, «Enviar…» lo abre con título y URL. Al desactivar el enlace muere; reactivarlo da una URL nueva.

### Modo «Editar» (`?editar`)

- «Editar» añade `?editar` y «Listo» lo quita, **reemplazando** la entrada del historial: recargar no saca del modo y Atrás no vuelve a él. Con la Colección vacía, el buscador recibe el foco al entrar.
- **Nombre**: campo editable con tamaño de título. Guarda al salir del campo o con Enter; Escape revierte. Un `400` o `409` se muestra bajo el campo y el nombre vuelve al guardado.
- **Buscador del Catálogo**: reutiliza `GET /api/series?q=`. Cada resultado lleva «Añadir», que la pone al final; las que ya están dicen «Ya está». Una a una, sin selección múltiple.
- **Lista compacta**: cada fila lleva asa de arrastre, portada, título, «Capítulo N» del Progreso si lo hay, y «Quitar».
- **Quitar con Deshacer**: quitar no pide confirmación. Manda el `DELETE` al instante y muestra un aviso (`Toast`) «Quitada «título»» con «Deshacer» durante unos 5 s. «Deshacer» vuelve a añadir la Serie (queda al final) y reemplaza el orden con la Serie en su posición anterior. Si falla, lo dice otro aviso (`Toast`), que sigue visible aunque se haya pulsado «Listo». Un hueco se quita y se deshace igual.
- **Una acción tras otra**: el reemplazo de orden borra lo que no lleve, así que añadir, quitar, «Deshacer» y arrastrar van en cola y cada una parte de la lista que el servidor tiene tras la anterior, no de la lista pintada (que se queda vieja hasta que llega el refresh). Así dos «Deshacer» seguidos devuelven las dos Series. El issue pedía reponer «el orden de antes de quitarla»; esa foto también borraría una Serie añadida entretanto, por eso se reconstruye sobre la lista actual.
- **Arrastre**: `@dnd-kit` (`core` + `sortable`). Sensor de ratón, táctil con pulsación larga y teclado (Espacio coge, flechas mueven, Espacio suelta), con anuncios para lector de pantalla. La fila levantada sube a la sombra de los flotantes y escala 1,02; al soltar se asienta en 200 ms.
- **Optimista con aviso**: al soltar, la lista se mueve al instante y se manda el orden completo por PATCH. Si falla, vuelve a su sitio y aparece un aviso corto en la página.
- **Borrar Colección**: al pie del modo. AlertDialog de confirmación («¿Borrar «isekai»? Se quitan sus 12 Series de la lista; las Series siguen en el Catálogo»), el patrón que ya usa el menú de Capítulo.

## Añadir desde la página de Serie

Junto a «Seguir», un botón que dice «Colecciones» o, si la Serie ya está guardada, «En N Colecciones». Abre un panel (`Popover` con diálogo) con cada Colección: su mini-mazo, su nombre, «N Series» y una casilla.

- **Marcar añade y desmarcar quita al instante**, sin bloquear la siguiente casilla, y **el panel sigue abierto**. La casilla con su petición en vuelo queda en solo lectura, para que marcar y desmarcar la misma no se crucen. Si el servidor dice que no (tope de 100), la casilla vuelve y el motivo aparece en el panel. Cierra al pulsar fuera o con Escape, con el foco devuelto al botón.
- **Crear y añadir en un gesto, dentro del panel**: el campo «Nueva Colección» y «Crear y añadir» viven al pie. Es un diálogo y no un `Menu`, porque un `Menu` contiene el foco y se come las teclas como typeahead: un campo anidado no recibe el teclado. Errores (nombre repetido, topes) en el panel.
- Mientras guarda, ningún control del panel se deshabilita: deshabilitar quita el foco y el panel deja de oír Escape y Tab.
- **Solo añade**: no ofrece seguir la Serie. Seguir sigue siendo su propio botón.
- El lector **no** lleva este control: mantiene su barra mínima. Añadir se hace desde la página de Serie o desde la Colección.

## Vista pública compartida

Ruta `/compartida/<shareId>`, fuera de `/biblioteca`. Pública, sin sesión.

- **Vitrina «Una Serie por pantalla»** (#49): cabecera con «Colección», el nombre y «N Series · en este orden» (solo las visibles). Debajo, el **mazo**: cada Serie es una tarjeta enlazada a su página de Serie, con la portada casi a ancho completo, pintada por detrás con esa misma portada desenfocada bajo un velo oscuro, numerada «01 / 12» en el orden curado, con el chip «Capítulo N» del **Progreso del dueño** y el título cortado a 3 líneas. Ni Página, ni porcentaje, ni marcas de Leído.
- **Navegación**: se pasa de tarjeta deslizando (desplazamiento nativo con snap, sin librería de carrusel) y la siguiente asoma por la derecha; «Desliza →» solo en la primera tarjeta y solo en pantallas táctiles. En escritorio se ven varias tarjetas a la vez, con flechas de anterior y siguiente. Debajo, una **tira de miniaturas** hace de índice: cada miniatura salta a su tarjeta; la primera a la vista queda marcada como actual (`aria-current`) y las demás a la vista se aclaran. Con una sola Serie no hay tira.
- Cada tarjeta se anuncia como «N de total: título, Capítulo N». Sin portada, la tarjeta muestra la inicial del título.
- Las tarjetas se pintan en el servidor; la parte cliente es solo el carril (flechas, tira, observador de intersección). Las portadas entran con un fundido de 200 ms, pero se ven sin JavaScript y sin esperar a hidratar: solo la que aún carga al hidratar entra con el fundido.
- **No identifica al dueño**: ni @usuario ni nombre visible, tampoco en los metadatos.
- Ningún control de edición. Los huecos de Series no disponibles se ocultan.
- **Invitación discreta al pie**: sin sesión, «Crea tus propias Colecciones en Suki» con «Crear cuenta» (registro) y «Explorar el Catálogo»; con sesión, «Crear una Colección» (Biblioteca). También con la Colección vacía, que dice «Esta Colección aún no tiene Series.».
- **Vista previa del enlace**: título = nombre de la Colección, descripción «N Series en Suki» e imagen = portada de la primera Serie visible, servida desde nuestro dominio (`/api/covers/<slug>`) como el resto de portadas. Si esa Serie no tiene portada, no hay imagen: no se toma la de la siguiente. No se genera ni se cachea ninguna imagen propia: el proxy solo reenvía en streaming (PRODUCT.md prohíbe republicar imágenes en v1).
- Barra normal de la app (Catálogo, Entrar, tema) para que quien llega pueda navegar.
- **Por petición, sin caché** (`force-dynamic`): el Progreso del dueño cambia mientras lee y una respuesta con datos de un Usuario no debe quedar en caché compartida.
- `shareId` inexistente o desactivado → `404`.

## Pruebas

Tres puntos, los mismos que ya usa el repo (`v1.md`): HTTP, navegador con Playwright y recorrido real con Reticle.

- **HTTP**: POST/PATCH/DELETE de Colecciones; POST/DELETE por Serie; topes 20/100 con `409`; nombre duplicado `409`; nombre vacío `400`; `404` sobre Colección ajena en los tres métodos; `401` sin sesión; orden tras reordenar y posiciones compactas al quitar; añadir duplicado idempotente; enlace activado, rotado al reactivar y revocado (`404`).
- **Navegador**: crear desde Biblioteca (diálogo → modo «Editar» con el buscador enfocado) y desde el panel de la Serie; marcar y desmarcar varias Colecciones sin cerrar el panel; añadir por buscador; quitar y «Deshacer» a la posición exacta; arrastrar con `@dnd-kit` (ratón y teclado); renombrar con reversión al fallar; borrar con diálogo; vitrina privada con el hueco en su posición y «Editar»/«Listo» por URL; mini-mazo con 0–3 capas; `/compartida/<shareId>` como vitrina numerada con el Capítulo del dueño, la tira de miniaturas, la invitación y la portada de la primera Serie visible en `og:image`.
- **Reticle**: crear → «Editar» → añadir → quitar → borrar; compartir desde el panel → desactivar → reactivar. El arrastre no se guarda como flujo (el destino del drag solo vive en la sesión): se prueba con Playwright.
- **Cascada y borrado lógico**: borrar el Usuario borra sus Colecciones; marcar una Serie conserva su posición en la Colección y la oculta del Catálogo, la Búsqueda, «Continúa leyendo» y los Seguimientos.

Prior art: `tests/follow.spec.ts` (contrato HTTP + UI con sesión verificada en navegador), `tests/read.spec.ts` (mutaciones idempotentes y diálogo de confirmación), `tests/schema-cascade.spec.ts` (cascadas).

## Tickets

Cinco cortes verticales; cada uno atraviesa esquema, API, UI y tests, y es verificable por sí solo.

1. [#44 Borrado lógico de Series](https://github.com/maxff77/manhwa/issues/44) — `deletedAt`, la migración de identidad marca en vez de borrar, filtros en Catálogo, Búsqueda, página de Serie, «Continúa leyendo» y Seguimientos. Sin bloqueos.
2. [#45 CRUD de Colecciones y Biblioteca](https://github.com/maxff77/manhwa/issues/45) — API de Colecciones, topes, sección Colecciones con mosaico y creación vacía, Dropdown en la página de Serie (rediseñados en #49). Sin bloqueos.
3. [#46 Página de la Colección](https://github.com/maxff77/manhwa/issues/46) — buscador para añadir, quitar, renombrar inline, borrar con diálogo, hueco «Serie no disponible». Bloqueado por #44 y #45.
4. [#47 Arrastre y orden](https://github.com/maxff77/manhwa/issues/47) — `@dnd-kit`, PATCH de orden optimista con aviso al fallar, compactación. Bloqueado por #46.
5. [#48 Compartir por enlace](https://github.com/maxff77/manhwa/issues/48) — `shareId`, interruptor con copia, `/compartida/<shareId>` con el Capítulo del dueño. Bloqueado por #46.

Después, [#49 Rediseño visual](https://github.com/maxff77/manhwa/issues/49): vitrina, modo «Editar» por URL, Deshacer, panel de compartir, mini-mazo, panel de la Serie y metadatos del enlace, sin tocar API ni modelo.

Los cinco son sub-issues de #31 con los bloqueos como dependencias nativas de GitHub: la frontera arranca en #44 y #45, que pueden trabajarse en paralelo.

## Fuera de alcance

- **Descripción y portada propia** de la Colección: el nombre basta en v1.
- **Colecciones públicas descubribles, colaborativas o con seguidores**: solo enlace de solo lectura.
- **«Guardados» del sistema**: se crea como cualquier Colección.
- **Job de ausencias de la Fuente**: `deletedAt` solo lo llena la migración de identidad. Detectar que Olympus retiró una Serie exige decidir cuántas pasadas sin verla antes de marcarla, para no ocultar Series por un fallo del anti-bot.
- **Detección de conflicto al reordenar**: última escritura gana, sin campo de versión.
- **Añadir desde el lector** y **selección múltiple** en el buscador de la Colección.
- **Imagen propia para la vista previa** compuesta con portadas: sería republicar imágenes.
- **Alternar mazo y rejilla** en la vitrina, reordenar desde la vitrina (solo en «Editar») y gestos propios más allá del desplazamiento nativo.

## Riesgos

- **Progreso del dueño en público**: quien tenga el enlace ve por qué Capítulo va el dueño, y se actualiza en vivo. Decidido explícitamente; el dato se limita a «Capítulo N» y la página no dice de quién es.
- **Enlace filtrado**: cualquiera con la URL ve la lista hasta que el dueño la desactiva. Reactivar da una URL nueva, así que apagar es una revocación real.
- **Borrado lógico parcial**: una Serie que Olympus retire del catálogo no se marca sola; el hueco solo aparece tras una fusión de duplicados. El marcador es correcto pero poco frecuente hasta que exista el job.
- **Arrastre en listas de 100**: el PATCH manda la pertenencia completa en cada soltado. Aceptado con el tope de 100; si molesta, migrar a un endpoint de movimiento por posición.
- **Mazo de 100 Series**: se recorre de una en una; la tira de miniaturas es el índice y no se puede quitar. Cada tarjeta lleva `content-visibility: auto` para que las lejanas no pinten su desenfoque; el coste en un móvil modesto no está medido.
- **Vista previa sin imagen**: no está verificado que `/api/covers/<slug>` (nuestro proxy, pública) se sirva a los rastreadores de las apps de mensajería. Si no lo hace, la vista previa sale sin imagen y nada se rompe.
