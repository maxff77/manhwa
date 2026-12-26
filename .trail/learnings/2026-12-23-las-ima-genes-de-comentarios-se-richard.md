---
title: "Las imágenes de Comentarios se suben antes de comprobar cupo y bloqueo, para no esperar al almacenamiento con el cerrojo tomado"
author: Richard
date: 2026-12-23
branch: main
cost: { minutes: 1, tokens: 69579 }
id: l-a4cccf89
scope: repo
status: active
src: agent
touches:
  - src/lib/comments.ts
---

## Decided
La imagen se reencodea y se sube antes de la transacción, porque hacerlo dentro dejaría el cerrojo por cuenta tomado mientras responde el almacenamiento; si no se publica, se descarta. Si el descarte falla, se registra el huérfano y se responde con el motivo original, porque de otro modo el cliente recibía un 500 en lugar del rechazo real.
In the code: createComment en src/lib/comments.ts.

## Watch out
Una cuenta sin cupo o bloqueada todavía puede gastar CPU y escrituras en el almacenamiento, porque esas comprobaciones van después de subir. En #81 no se ve nada en la interfaz porque es solo el servidor: adjuntar y ver la imagen es #82.
