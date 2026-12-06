---
title: "En un panel flotante no se deshabilita el control con foco mientras guarda: solo lectura, y las casillas se marcan al instante"
author: Richard
date: 2026-12-06
branch: design/theme-uber
cost: { minutes: 59, tokens: 823328 }
id: l-0cd56965
scope: repo
status: active
src: agent
touches:
  - src/lib/collections.ts
  - src/components/collection-showcase.tsx
  - "src/app/compartida/[shareId]/page.tsx"
  - src/components/collection-share.tsx
  - src/components/collection-editor.tsx
  - "src/app/biblioteca/colecciones/[id]/page.tsx"
  - src/components/mini-deck.tsx
  - src/components/new-collection.tsx
  - src/components/collection-picker.tsx
  - DESIGN.md
---

## Decided
- In the Serie panel (Popover) and the Compartir panel, controls that keep focus while a request is in flight use `isReadOnly`, never `isDisabled`. React Aria drops focus from a disabled control, and the overlay then stops hearing Escape and Tab: the panel did not close with Escape.
- The Colección checkboxes in the Serie panel toggle optimistically, outside any `useTransition`: flip local state, send the request, revert and show the reason in the panel if it fails, else `router.refresh()`. A transition's `pending` lasts until the refresh finishes, so it blocked the second checkbox.
- «Crear y añadir» has no `isDisabled={!name.trim()}`: it disabled the button right after creating (the name is cleared) and focus fell out of the panel. The server answers 400 with its reason.
- The deck card veil starts at 65 %, not 55 %. With a pure white cover, the 90 % white «01 / 12» text over a 55 % veil gives 3.94:1 (fails AA); 65 % gives 5.6:1.
- In the Colección edit mode, add, remove, Deshacer and drag run one after another in a queue. Each one builds the order from the list the server has after the previous one, not from the painted list. The painted list stays old until the refresh arrives.
- That server list is read again from the page data only at rest: while a transition is pending, each action updates it itself when it succeeds. `pending` from `useTransition` lasts until the `router.refresh()` inside the action has rendered.
- Deshacer errors go out as a Toast, not as page text: the button lives in the Toast and can be pressed after «Listo», when the editor is gone.

## Tried and ruled out
- `isDisabled={pending}` on the Checkbox and the Switch: focus loss, Escape dead.
- A Reticle `click` on the checkbox label text: Reticle's synthetic click reaches only `usePress` and does not toggle a HeroUI/React Aria Checkbox, so the check came back `no`. Real input (Playwright, a person) does toggle on a label click. Use Reticle's `check` / `uncheck` actions instead.
- What issue #49 asked for: resend «the order from before it was removed». The order PATCH replaces the whole membership and deletes any id that is missing, so that snapshot deletes a Serie added in between. If another Serie was removed in between, the PATCH answers 400.
- Building the order from the latest `rows` the page received: two quick Deshacer presses lost a Serie, because the second one used a list from before the first refresh.

## Watch out
- Covers do not load in dev nor in the e2e harness: test data uses `https://cdn.example/...` and the CSP `img-src` (next.config.ts) only admits the Source origins plus `data:` and `blob:`. `page.route` cannot help, because the CSP blocks the request first. For a visual review, seed `coverSourceUrl` as `data:image/svg+xml;utf8,...` in a throwaway spec.
- The site header overflows at 390 px when it carries a back link, the @usuario and the theme button (about 7 to 15 px). Seen during the #49 review; it is older than #49 and not fixed there.

In the code: src/components/collection-picker.tsx (toggle, createAndAdd), src/components/collection-share.tsx (Switch isReadOnly), src/components/collection-showcase.tsx (veil from-background/65), next.config.ts (img-src).
- Any new action that sends `seriesIds` must go through the same queue and the same server list, or it can delete Series.
- The regression test delays the `_rsc` responses with `page.route` to widen the window. Without the delay the race rarely shows.

In the code: src/components/collection-editor.tsx (`known`, `serial`, `undo`, `reorder`); tests/collections.spec.ts, the test «dos «Deshacer» seguidos devuelven las dos Series a su sitio aunque el refresh llegue tarde (#49)».
