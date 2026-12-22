---
title: "Los comentarios ahora incluyen imagen adjunta, edicion de 15 minutos y push opcional, y se entregan en cinco cortes con moderacion antes de imagenes y push"
author: Richard
date: 2026-12-16
branch: design/theme-uber
cost: { minutes: 12, tokens: 1297717 }
id: l-57897a58
scope: repo
status: active
src: agent
touches:
  - GLOSSARY.md
  - docs/specs/comments.md
  - prisma/schema.prisma
  - docs/agents/issue-tracker.md
  - docs/agents/triage-labels.md
---

## Decided
Decidido por el usuario el 2026-12-15, ampliando la decision del 16 de noviembre (comentarios propios, no widget externo). Esa decision dejaba fuera imagenes, edicion y push; ya no vale en esos tres puntos.
- Entran: una imagen por Comentario, edicion durante 15 minutos con marca "editado" y sin historial, y push opcional solo de Respuestas y Menciones (nunca de Me gusta). La campana dentro de la app se mantiene.
- Imagen: JPEG, PNG o WebP hasta 5 MB, reencodeada en servidor a WebP de hasta 1600 px (quita EXIF), guardada en R2 y servida desde una ruta propia para no tocar la CSP. Solo cuentas con mas de 24 h y 10 imagenes al dia. Eliminar borra el archivo sin conservarlo.
- Las sugerencias al escribir @ salen solo de participantes del Hilo, para que no sirvan para listar Usuarios.
- Push: interruptor propio en Ajustes, apagado por defecto, ofrecido una vez tras el primer Comentario.
- Orden de entrega: Hilo de Serie, Respuestas y edicion, Menciones y campana, moderacion, y al final imagenes y push. La moderacion va antes porque mas alcance sin moderacion es mas riesgo.
- Sin perfil publico por ahora.
In the code: docs/specs/comments.md y GLOSSARY.md (commit 5fcae33); issues #64 (padre) y #65 a #69 (cortes, bloqueados en cadena).

## Tried and ruled out
- Guardar imagenes en Postgres como bytea (infla la base) o en disco del servidor (no sobrevive a un despliegue sin volumen): se eligio R2.
- Notificar los Me gusta: llenaria la campana; si hace falta, se anaden despues agrupados.

## Watch out
- Las imagenes de comentarios construyen la parte de R2 que el pipeline de imagenes dejo disenada y no construida.
- Las rutas de imagen propias no deben caer bajo la regla NetworkFirst por defecto de Serwist ni el service worker responder a otro origen.
- En docs/specs/comments.md el apartado de riesgos aun dice "Notificaciones sin push": quedo obsoleto.
- Las dependencias entre #65 y #69 son solo texto en los cuerpos, no dependencias nativas de GitHub.
