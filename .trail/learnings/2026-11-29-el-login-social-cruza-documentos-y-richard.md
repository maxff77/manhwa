---
title: El login social cruza documentos y el replay de Reticle no puede seguirlo
author: Richard
date: 2026-11-29
branch: design/theme-uber
cost: { minutes: 30, tokens: 7721351 }
id: l-69482704
scope: repo
status: active
src: agent
touches:
  - ".env.example"
  - ".reticle/flows/manhwa-927de0d9/drive-a-visitor-signs-in-with-discord-from-the-login-s.json"
  - ".reticle/flows/manhwa-927de0d9/drive-un-visitante-entra-con-google-desde-entrar-y-que.json"
  - ".reticle/intent/drive-a-visitor-signs-in-with-discord-fr/intent.json"
  - ".reticle/intent/drive-un-visitante-entra-con-google-desd/intent.json"
  - ".reticle/intent/entrar/intent.json"
  - ".reticle/intent/index.json"
  - docs/specs/auth.md
  - playwright.config.ts
  - src/app/ajustes/page.tsx
---

OAuth fake provider cannot replay a click that replaces the document
## Decided
The fake OAuth provider exercises Better Auth state, PKCE, callback and session creation. Google and Discord sign-in were verified live with Reticle (verified:yes) and by Playwright (10 OAuth tests).

## Tried and ruled out
- disableRedirect + window.location.assign in signIn.social: still a full document load, so replay reports session_lost exactly as before. Reverted.
- Adding a sequence-level expect to the saved flow: does not help; the grader loses the socket at step 0 regardless of what the step declares.

## Watch out
- A journey whose first step is a click that navigates to another origin (OAuth authorize) cannot be graded by reticle_verify: the runner only follows documents for a `navigate` step, not for an `act` click. Report it as not proved by replay, never as passing.
- The two saved OAuth flows are kept as recorded evidence of the live drive, labelled oauth; they replay as unverifiable, which is honest.
