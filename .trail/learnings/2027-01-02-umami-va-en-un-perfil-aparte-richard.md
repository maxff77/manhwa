---
title: Umami va en un perfil aparte para que nunca frene una publicación de Suki
author: Richard
date: 2027-01-02
branch: main
cost: { minutes: 14, tokens: 136881 }
id: l-4cab40a8
scope: repo
status: active
src: agent
touches:
  - deploy/compose.yml
  - deploy/publish.sh
  - scripts/check-publish.sh
---

## Decided
#118: los servicios de analíticas quedan fuera del arranque normal y se encienden después de que Suki responda, porque el script de publicación del servidor no se actualiza solo y un servicio más en el arranque normal podría tumbar la publicación. Umami tiene su propio rol de base, sin acceso a la de Suki.
## Tried and ruled out
Comprobar la rotación diaria solo mirando la variable no prueba a Umami; se leyó el código de la imagen fijada: vacío es mensual y un valor desconocido deja la clave fija.
## Watch out
Hasta copiar a mano el script nuevo al servidor, Umami no arranca. Su base todavía no se copia. En local, una carpeta sin rastrear con otro proyecto hace fallar el typecheck y el build de pruebas.
In the code: deploy/compose.yml (perfil stats, umami-db), deploy/publish.sh, scripts/check-publish.sh, SALT_ROTATION=day, claude-remotion-skill/.
