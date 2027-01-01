# Suki

Plataforma de lectura de manhwa en español: catálogo, lector webtoon, biblioteca personal y lectura offline.

## Language

**Serie**:
Obra de manhwa, independiente de la Fuente de la que se obtiene.
_Avoid_: cómic, manga, título

**Catálogo**:
Conjunto de Series ingestadas desde las Fuentes de contenido, visible para cualquier visitante.
_Avoid_: inventario, listado, librería

**Búsqueda**:
Consulta textual de un visitante o Usuario sobre los títulos del Catálogo.
_Avoid_: filtro, búsqueda avanzada

**Filtro**:
Restricción sobre un atributo de las Series del Catálogo (género o estado), aplicable sola o junto a una Búsqueda.
_Avoid_: búsqueda, categoría

**Destacada**:
La Serie que el inicio propone ese día, con el motivo por el que aparece.
_Avoid_: portada, hero, Serie del día

**Serie conocida**:
Serie de la lista que mantiene el proyecto para proponer qué leer cuando aún no hay señales de los Usuarios.
_Avoid_: famosa, popular

**Gusto**:
Serie conocida o género que un Usuario elige al crear su cuenta para orientar sus recomendaciones. Elegir una Serie como gusto no es un Seguimiento.
_Avoid_: preferencia, favorito, interés

**Fuente**:
Sitio externo del que se obtiene contenido o metadata (Olympus, MangaDex).
_Avoid_: scraper, proveedor, backend

**Fuente de contenido**:
Fuente que expone Series, Capítulos y Páginas (Olympus en v1).
_Avoid_: origen, scraper

**Fuente de metadata**:
Fuente que solo aporta metadata de Series, sin Capítulos ni Páginas (MangaDex).
_Avoid_: proveedor de datos

**Adaptador de fuente**:
Implementación de la interfaz `SourceAdapter` que traduce una Fuente a los datos que consume la plataforma.
_Avoid_: plugin, conector

**Capítulo**:
Unidad de lectura de una Serie, con orden y número propios de su Fuente.
_Avoid_: episodio

**Página**:
Cada imagen que compone un Capítulo; es la unidad de lectura y de caché.
_Avoid_: imagen, slide

**Página oculta**:
Página que se conserva pero no se entrega al Usuario por ser publicidad. No cuenta en la numeración ni en el total del Capítulo.
_Avoid_: página borrada, página filtrada

**Biblioteca**:
El conjunto de Series que un Usuario sigue, junto con su Progreso y sus Colecciones.
_Avoid_: lista, favoritos, librería

**Colección**:
Lista con nombre y curada por un Usuario (p. ej. «isekai», «para un viernes»). No implica seguir sus Series.
_Avoid_: playlist, lista de reproducción

**Seguimiento**:
Serie que un Usuario marca explícitamente para seguir; alimenta su Biblioteca y las alertas de Capítulos nuevos. No es una Colección.
_Avoid_: favorito, suscripción

**Alerta**:
Aviso que recibe un Usuario cuando una Serie que sigue publica un Capítulo nuevo. Solo cubre Capítulos descubiertos después de ese Seguimiento.
_Avoid_: notificación, push, aviso

**Usuario**:
Persona con cuenta en la plataforma, dueña de su Biblioteca y sus Colecciones.
_Avoid_: cuenta, lector, perfil

**Hilo**:
Conjunto de Comentarios de una Serie o de un Capítulo, con sus Respuestas anidadas.
_Avoid_: discusión, foro

**Comentario**:
Aporte público de un Usuario en el Hilo de una Serie o de un Capítulo.
_Avoid_: mensaje, post, opinión

**Edición**:
Cambio que el autor hace al texto de su Comentario dentro de los 15 minutos siguientes a publicarlo; el Comentario queda marcado «editado». No guarda historial.
_Avoid_: corrección, versión

**Imagen adjunta**:
Una imagen opcional de un Comentario, con marca opcional de spoiler (se ve borrosa hasta pulsarla). Solo la adjuntan cuentas con más de 24 h.
_Avoid_: foto, archivo, GIF

**Respuesta**:
Comentario que cuelga de otro Comentario, a cualquier profundidad.
_Avoid_: réplica

**Reacción**:
Emoji de un set fijo (👍 ❤️ 😂 😮 😢) que un Usuario deja en un Comentario; una por Usuario y Comentario, se puede cambiar o quitar.
_Avoid_: voto, like, me gusta

**Reacción de Hilo**:
Emoji del mismo set que un Usuario deja sobre una Serie o un Capítulo, encima de su Hilo; una por Usuario en cada Serie y en cada Capítulo.
_Avoid_: voto, valoración, puntuación

**Mención**:
Referencia a otro Usuario por su `@username` dentro de un Comentario.
_Avoid_: etiqueta, tag

**Reporte**:
Aviso de un Usuario a los Moderadores sobre un Comentario.
_Avoid_: denuncia, flag

**Moderador**:
Usuario con permiso para revisar Reportes y ocultar, restaurar o eliminar Comentarios.
_Avoid_: admin, staff

**Comentario oculto**:
Comentario retirado de la vista pública de forma reversible por un Moderador.
_Avoid_: borrado, eliminado

**Comentario eliminado**:
Comentario retirado de forma permanente; si tiene Respuestas, deja una lápida en su lugar.
_Avoid_: oculto, borrado

**Bloqueo de comentarios**:
Prohibición que un Moderador pone a un Usuario de publicar y editar Comentarios. Al ponerla se ocultan los suyos; al quitarla no se restauran.
_Avoid_: ban, suspensión

**Notificación**:
Aviso dentro de la app de una Respuesta o Mención recibida. El Usuario puede activar además un push del mismo aviso; las Reacciones no generan Notificación.
_Avoid_: alerta, push

**Progreso**:
Posición de lectura de un Usuario dentro de una Serie: último Capítulo donde el Usuario leyó de verdad (bajó más allá de la Página donde empezó) y su Página. Abrir un Capítulo para mirarlo no lo mueve.
_Avoid_: historial, marca

**Leído**:
Marca de un Usuario sobre un Capítulo: lo terminó o lo marcó a mano. Vive en la cuenta.
_Avoid_: visto, terminado

**Lectura**:
Conteo anónimo de que alguien leyó un Capítulo (bajó más allá de la Página donde empezó), sumado por Serie y día. No dice quién leyó y no es una marca de Leído.
_Avoid_: vista, visita

**Descarga**:
Copia local de las Páginas de un Capítulo en el dispositivo de un Usuario, legible sin conexión. Vive en el dispositivo, no en la cuenta.
_Avoid_: caché, copia offline

**Precarga automática**:
Descarga que la aplicación inicia sin una petición explícita del Usuario, bajo su permiso, del próximo Capítulo no leído de una Serie en lectura.
_Avoid_: autodescarga, descarga automática

**Selección**:
Modo de la página de una Serie en el que un Usuario marca Capítulos (por casilla, atajo o Rango) para descargarlos juntos. Es la única vía para crear una Descarga (manual, a diferencia de la Precarga automática). El Rango es el atajo que marca todos los Capítulos entre dos Capítulos tocados. Se guarda por número de Capítulo, no por posición.
_Avoid_: lote, multiselección

**Cola de descarga**:
Capítulos pendientes de descargar, en orden de lectura y de uno en uno. Se guarda en el dispositivo, se retoma sola al reabrir la app y se purga al cerrar sesión y al borrar la cuenta. Un fallo deja en error solo a ese Capítulo; si ya tenía una copia legible y fallaba al actualizarla, la copia se conserva y se anota la causa. Cancelar la Cola quita lo que no ha empezado y el Capítulo en curso termina; cancelar un Capítulo concreto corta su descarga, conservando la copia legible si la había y descartando lo incompleto.
_Avoid_: cola de bajada
