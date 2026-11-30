---
version: 1
slug: "src-app-ajustes-page-tsx"
primary_target: "src/app/ajustes/page.tsx"
related_targets: []
---

# Ajustes (`/ajustes`)

Mode: Operate. Llega un Usuario con sesión. Tareas: saber con qué cuenta está y cómo entra (contraseña, Google, Discord), ver y cerrar sesiones por dispositivo, salir de este dispositivo, pedir un enlace para cambiar o crear la contraseña, elegir nombre de usuario si no tiene, y borrar la cuenta.

Decidido con el usuario (2026-11-30): resumen de la cuenta y lista de sesiones. No se cambia la contraseña sin salir de Ajustes ni se vinculan proveedores. Se añade «Cerrar sesión».

## Direction contract

THESIS: Ajustes es una ficha de cuenta con secciones de distinto peso: identidad, sesiones, contraseña y, apartado al final, el borrado. Rechaza la pila de cuatro tarjetas iguales con los avisos arriba del todo.

OWN-WORLD: Monocromo Uber de DESIGN.md: superficies `surface` sobre el lienzo, radios de 4 px, Geist, números tabulares. «Este dispositivo» es un chip negro, como el «Capítulo N» de la home. El único color es el estado: verde para los avisos de éxito y rojo solo para errores y borrado. Las filas dicen «Iniciada hace X» porque Better Auth solo renueva `updatedAt` una vez al día.

STORY: El Usuario ve su @nombre, su email y cómo entra. Encuentra el dispositivo que no reconoce por su navegador, su sistema y cuándo se usó por última vez, y lo cierra. Pide un enlace de contraseña sin volver a escribir su email. Para borrar la cuenta abre un diálogo que le pide email y contraseña.

FIRST VIEWPORT: Columna de 672 px como máximo. Título «Ajustes». Debajo, la cabecera de cuenta en una superficie: avatar con iniciales, @usuario, email y chips de método de acceso, con «Cerrar sesión» a la derecha. Si no hay nombre de usuario, aquí va un aviso con su formulario. Después, la sección Sesiones con una fila por dispositivo y su botón «Cerrar». Siguen Contraseña y, separada por más aire, Borrar cuenta.

FORM: Ficha de cuenta por secciones. Posición 1 de 1 (extensión de una superficie Operate del mismo mundo). seed: none (composición fijada por el usuario en shape; no hubo sorteo)

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
