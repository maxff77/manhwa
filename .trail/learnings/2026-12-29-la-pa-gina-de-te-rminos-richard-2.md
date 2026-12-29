---
title: "La página de términos describe la moderación y el acceso de hoy, y la aceptación es solo un aviso"
author: Richard
date: 2026-12-29
branch: feat/104-terminos-fixes
cost: { minutes: 30, tokens: 1226924 }
id: l-10408cba
scope: repo
status: active
replaces: l-af53f9a3
src: agent
touches:
  - src/components/auth-form.tsx
  - src/app/terminos/page.tsx
  - src/lib/moderation.ts
  - src/lib/comments.ts
---

#104: /terminos es un borrador que el operador revisa antes de producción. La aceptación es solo un aviso en el formulario compartido src/components/auth-form.tsx, sin casilla, sin guardar nada y sin migración, porque así lo pide el ticket. Cada afirmación de src/app/terminos/page.tsx sale del código (src/lib/moderation.ts y src/lib/comments.ts), porque si cambian las sanciones o el acceso sin cuenta el texto miente y las pruebas no lo detectan. La frase de la lápida es condicional porque deleteComment deja HIDDEN lo que ya estaba oculto: solo un Comentario a la vista y con Respuestas visibles deja «Comentario eliminado». No afirma licencia sobre las obras, porque no la hay declarada.
