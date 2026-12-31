---
title: Borrar o cancelar un Capítulo corta sus peticiones antes de borrar
author: Richard
date: 2026-12-31
branch: worktree-agent-ada4a17b6e143c5d5
cost: { minutes: 1, tokens: 150181 }
id: l-d8513256
scope: repo
status: active
src: agent
touches:
  - src/lib/downloads.ts
  - src/lib/download-queue.ts
---

#110: la interfaz borra con removeDownload o removeSeries de src/lib/download-queue.ts, porque al borrar con deleteDownload a secas la descarga en curso reescribía el registro y el Capítulo reaparecía (reproducido frenando las peticiones de Páginas). removeDownload saca de la Cola, aborta y espera a que se deje de escribir antes de borrar, porque en otro orden queda una escritura pendiente. deleteDownload queda para la purga y la evicción. Todo lanzador nuevo de descargas tiene que tomar la guarda stopGuard antes de su primera espera, porque si no un borrado hecho durante esa espera no lo frena. purgeDownloads sube el contador otra vez al final porque lo pedido durante la purga volvía a escribir las marcas de Progreso: la prueba de cierre de sesión falló 1 de 8 veces y con el cambio pasó 30 de 30.
