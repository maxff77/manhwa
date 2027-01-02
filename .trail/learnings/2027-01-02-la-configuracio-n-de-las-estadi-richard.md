---
title: "La configuración de las estadísticas se lee al ejecutar, así que la política de seguridad y el rastreador salen del servidor en cada petición"
author: Richard
date: 2027-01-02
branch: main
cost: { minutes: 1, tokens: 115591 }
id: l-9e12a72c
scope: repo
status: active
src: agent
touches:
  - playwright.config.ts
---

## Decided
La política de seguridad de contenido pasó a un proxy y el rastreador se carga desde una ruta dinámica, porque next.config y las páginas estáticas quedan fijados al construir y la misma imagen tiene que servir con y sin Umami. De las direcciones salen solo los utm_*, porque el resto lleva la clave de restablecer contraseña y el texto de las Búsquedas; la clave de un enlace compartido y el id de una Colección se ocultan aparte porque van en la ruta.
## Tried and ruled out
Comparar la dirección ya recortada para no contar repetidas: fallaba porque juntaba dos Colecciones en una sola visita. Aceptar cualquier URL que se deje leer: una dirección sin http:// se daba por configurada, porque localhost: se lee como protocolo.
## Watch out
No configurar Umami en producción hasta tener el borrado a 12 meses y la clave de visitante diaria, porque la página de privacidad ya lo promete. Cambiar la configuración de Umami sin publicar una versión nueva no llega a los dispositivos ya instalados, porque las páginas precacheadas guardan su política. El servidor de pruebas vacía las variables de Umami porque un .env.local lo contaminaba.
In the code: src/proxy.ts, src/app/estadisticas/route.ts, UMAMI_SCRIPT_URL, UMAMI_WEBSITE_ID, SALT_ROTATION=day, playwright.config.ts.
