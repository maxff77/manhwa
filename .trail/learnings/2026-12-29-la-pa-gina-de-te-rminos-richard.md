---
title: "La página de términos describe la moderación y el acceso de hoy, y la aceptación es solo un aviso"
author: Richard
date: 2026-12-29
branch: feat/104-terminos-impl
cost: { minutes: 8, tokens: 748309 }
id: l-af53f9a3
scope: repo
status: active
src: agent
touches:
  - src/components/auth-form.tsx
---

#104: /terminos es un borrador que el operador revisa antes de producción. La aceptación es solo un aviso en el formulario compartido src/components/auth-form.tsx, sin casilla, sin guardar nada y sin migración, porque así lo pide el ticket. Cada afirmación de src/app/terminos/page.tsx sale del código (src/lib/moderation.ts y src/lib/comments.ts), porque si cambian las sanciones o el acceso sin cuenta el texto miente y las pruebas no lo detectan. No afirma licencia sobre las obras, porque no la hay declarada.
