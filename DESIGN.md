---
name: Suki
library: "@heroui/react"
styles: "@heroui/styles"
modes:
  - light
  - dark
mode: operate
theme: "Uber preset, HeroUI Theme Builder (https://heroui.com/themes)"
source: "src/app/globals.css"
---

# Design System: Suki

The visual contract for the Suki platform: a working tool for finding, reading and tracking Series. The theme is the «Uber» preset from HeroUI's Theme Builder: monochrome, with neutral grays and small radii, and Geist as the application typeface. The covers carry the color; the interface does not compete with them. `src/app/globals.css` is the source of truth.

## Surface Mode: Operate

The visitor comes to get a job done: find a Serie, read a Capítulo, manage a Biblioteca. The page is first a working product of its category; the world serves it. Expression lives in type, palette, density and one signature move — never in replacing navigation, layout or standard controls. On every screen, the task, states and familiar affordances come first.

## Setup

Install `@heroui/react` and import HeroUI after Tailwind CSS:

```css
@import "tailwindcss";
@import "@heroui/styles";
```

Apply the semantic canvas colors at the application root:

```tsx
<body className="bg-background text-foreground">{children}</body>
```

Use `class="light"` or `data-theme="light"` for light mode and `class="dark"` or `data-theme="dark"` for dark mode. The `default` theme is the light theme.

### Application wiring

- `next-themes` writes the `light`/`dark` class on `<html>`, follows the system preference by default and keeps the choice in the browser. In the app bar (`SiteHeader`) the theme is changed with a single control: the header toggle without a session, «Tema» in Ajustes with one. The reader keeps its own toggle either way.
- `Geist` is loaded with `next/font` and exposed as `--font-sans`; HeroUI components inherit it. Do not add a second type system.
- The app shell is a top bar (`SiteHeader`) over a `max-w-6xl` content column, with a skip link before it. It is one dense tool row on three anchors — brand/back at the start, a segmented nav centred, account and theme at the end — styled by `.nh-*` rules in `globals.css`. Every screen names its way up: the two root screens (Inicio at `/` and Catálogo at `/catalogo`) show the wordmark; a screen below it shows «‹ Parent» in its place (the Serie shows «‹ Catálogo»). The centre segment carries Inicio, Catálogo and Biblioteca with icons and marks the section you are in. The active pill fills with `--segment` but that fill only measures 1.15:1 against the track in light mode, so the state is carried by a 1px inset accent hairline plus a weight step (600 → 700) and `aria-current="page"`; a screen that belongs to no section marks none. Biblioteca shows «‹ Catálogo» and marks its own pill. The screens under Biblioteca show «‹ Biblioteca» and drop that pill. Below `sm` only «Biblioteca» keeps its label (`data-keep-mobile`); the rest go icon-only and «‹ Parent» is the arrow alone, with the same accessible name. Below 360px «Biblioteca» is icon-only too. The account control is an initial in a circle linking to Ajustes, labelled «Ajustes de <usuario>». The theme toggle sits in the bar only when the screen has no session; a signed-in Usuario changes the theme in Ajustes. The bar's own links scale to 0.97 while pressed (not under reduced motion), and their `:hover` applies only with a fine pointer. The reader keeps its own bar: the whole «‹ Serie title · Capítulo N · page/total» block is one link back to the Serie, then Inicio (house icon) and the theme toggle. On mobile the bar stays one row; no drawer or second navigation model until a screen needs it.
- The account screens (Entrar, Crear cuenta, Recuperar, Restablecer) are the one exception to the `max-w-6xl` column. On `lg` and up the bar goes full width (`SiteHeader wide`, inset `px-10` / `xl:px-14`) over a split screen: on the left a wall of real catalog covers drifting slowly in columns, with the «Suki» wordmark at its foot; on the right the form, at most `max-w-sm`. The cover columns stop under reduced motion. Below `lg` only the form remains and no cover is downloaded. These screens hide the account link (`account={false}`): «Entrar» on Entrar points nowhere.
- Use semantic Tailwind utilities (`bg-background`, `bg-surface`, `text-muted`, `border-separator`) and HeroUI components. Raw neutral palette classes and hardcoded colors are out.
- Text in the product is Spanish; headings are sentence case and use the product name «Suki».

## Design Direction

- Build calm, modern interfaces with a clear content hierarchy.
- Prefer whitespace, typography, and surface levels over decoration.
- The accent is achromatic: black in light mode, near-white in dark mode. Primary actions, focus and selection use it. Do not add a decorative hue; status colors are the only hues in the interface, and they carry meaning.
- Compose interfaces from HeroUI components before creating custom primitives.
- Keep interactions accessible, keyboard friendly, and visibly focused.
- Let semantic tokens adapt the interface between light and dark modes.

## Colors

Use semantic HeroUI tokens and Tailwind utilities in product code. Raw values are included for design handoff and visual QA only. Do not branch component code by color mode.

| Role | Tailwind utilities | CSS variables | Light | Dark | Purpose |
| --- | --- | --- | --- | --- | --- |
| Canvas | `bg-background text-foreground` | `--background`, `--foreground` | `oklch(97.02% 0 0)`, `oklch(21.03% 0 0)` | `oklch(12% 0 0)`, `oklch(99.11% 0 0)` | Page background and primary content |
| Surface | `bg-surface text-surface-foreground` | `--surface`, `--surface-foreground` | white, foreground | `oklch(21.03% 0 0)`, foreground | Cards and non-floating containers |
| Secondary surface | `bg-surface-secondary` | `--surface-secondary` | `oklch(95.24% 0 0)` | `oklch(25.7% 0 0)` | Nested or lower-emphasis regions |
| Tertiary surface | `bg-surface-tertiary` | `--surface-tertiary` | `oklch(93.73% 0 0)` | `oklch(27.21% 0 0)` | Stronger surface separation |
| Overlay | `bg-overlay text-overlay-foreground` | `--overlay`, `--overlay-foreground` | white, foreground | `oklch(21.03% 0 0)`, foreground | Popovers, menus, dialogs, and tooltips |
| Backdrop | `bg-backdrop` | `--backdrop` | black at 50% | black at 60% | Content dimming behind overlays |
| Muted content | `text-muted` | `--muted` | `oklch(52.4% 0 0)` | `oklch(70.5% 0 0)` | Supporting text and secondary icons |
| Neutral action | `bg-default text-default-foreground` | `--default`, `--default-foreground` | `oklch(94% 0 0)`, foreground | `oklch(27.4% 0 0)`, `oklch(99.11% 0 0)` | Neutral controls and selected states |
| Accent | `bg-accent text-accent-foreground` | `--accent`, `--accent-foreground` | `oklch(0 0 0)`, `oklch(99.11% 0 0)` | `oklch(0.9848 0 0)`, `oklch(15% 0 0)` | Primary actions, focus, and selection |
| Success | `bg-success text-success-foreground` | `--success`, `--success-foreground` | `oklch(0.53 0.1355 153.06)`, near-white | `oklch(0.6514 0.1321 156.22)`, near-black | Positive outcomes and completed states |
| Warning | `bg-warning text-warning-foreground` | `--warning`, `--warning-foreground` | `oklch(0.8446 0.1525 80.6)`, near-black | `oklch(0.8803 0.1348 86.06)`, near-black | Caution and attention |
| Danger | `bg-danger text-danger-foreground` | `--danger`, `--danger-foreground` | `oklch(0.573 0.2249 21.97)`, near-white | `oklch(0.7044 0.1872 23.19)`, near-black | Errors and destructive actions |
| Field | `bg-field text-field-foreground` | `--field-background`, `--field-foreground` | white, foreground | `oklch(21.03% 0 0)`, foreground | Inputs and interactive fields |
| Border | `border-border` | `--border` | `oklch(90% 0 0)` | `oklch(28% 0 0)` | Component boundaries |
| Separator | `border-separator` | `--separator` | `oklch(92% 0 0)` | `oklch(25% 0 0)` | Quiet structural dividers |

Hover, focus, soft, inverse, and secondary or tertiary border colors are derived with `color-mix()`. Use utilities such as `bg-accent-hover`, `bg-accent-soft`, `text-accent-soft-foreground`, `border-border-secondary`, and `border-separator-secondary` instead of recreating those formulas.

**Accessibility overrides (WCAG 2.2 AA, required by PRODUCT.md):** the Uber export leaves light `--muted` at `oklch(55.17% 0 0)` (4.42:1 on the canvas) and light `--success` at `oklch(0.6277 0.1604 153.06)` (3.12:1 with its foreground). `globals.css` sets `--muted: oklch(52.4% 0 0)` (≥4.5:1 on every light surface, down to `surface-tertiary`) and `--success: oklch(0.53 0.1355 153.06)` (4.7:1). Every other exported pair already passes. Any change to these tokens is re-measured against AA before it ships.

## Typography

HeroUI inherits the application's font family and uses Tailwind's type scale. Preserve the component defaults unless the product has its own type system.

- Use concise, descriptive headings in sentence case.
- Use `text-foreground` for primary content and `text-muted` for supporting content.
- Keep body copy readable with a comfortable line height and constrained line length.
- Use tabular numbers for changing metrics, prices, counters, and aligned numeric data.
- Avoid all-caps labels except for short, established conventions.

## Layout

The spacing base is `--spacing: 0.25rem`, giving the system a 4px rhythm through Tailwind spacing utilities.

- Use consistent Tailwind gaps and padding rather than one-off values.
- Keep related controls and content visually grouped.
- Constrain wide reading layouts and size containers to their content.
- Avoid doubling parent and child padding in the same direction.
- Align sibling cards, controls, labels, and metrics to shared visual anchors.

## Shapes

The base radius is `--radius: 0.25rem` (4px). The field radius is `--field-radius: 0.25rem` (4px), the same as the base: fields and buttons share one corner.

| Utility | Formula | Value |
| --- | --- | --- |
| `rounded-xs` | `calc(var(--radius) * 0.25)` | 1px |
| `rounded-sm` | `calc(var(--radius) * 0.5)` | 2px |
| `rounded-md` | `calc(var(--radius) * 0.75)` | 3px |
| `rounded-lg` | `calc(var(--radius) * 1)` | 4px |
| `rounded-xl` | `calc(var(--radius) * 1.5)` | 6px |
| `rounded-2xl` | `calc(var(--radius) * 2)` | 8px |
| `rounded-3xl` | `calc(var(--radius) * 3)` | 12px |
| `rounded-4xl` | `calc(var(--radius) * 4)` | 16px |

Use the scale consistently. Inner media and nested surfaces should have a visibly related, usually smaller, radius than their parent.

## Elevation and Depth

- Use `shadow-surface` for cards and raised page content.
- Use `shadow-overlay` for floating layers such as dialogs, menus, and popovers.
- Use `shadow-field` for form controls when the component applies it.
- Dark mode intentionally removes surface and field shadows and gives overlays a subtle inset edge.
- Do not stack custom shadows on HeroUI components that already provide elevation.

## Components

- **Buttons:** Use semantic variants. `primary` is the main action, `secondary` is an alternative, `tertiary` is dismissive or low emphasis, `outline` is a bordered low-emphasis action, `ghost` is an unbordered low-emphasis action, `danger` is destructive, and `danger-soft` is a quieter destructive action. Prefer one primary action per context and reach for an existing variant instead of restyling a button.
- **Cards and surfaces:** Use `Card`, `Surface`, and semantic surface utilities. Create hierarchy with surface levels and spacing before adding borders.
- **Forms:** Use HeroUI field components so background, foreground, placeholder, border, focus, radius, validation, and disabled states stay consistent.
- **Status:** Use success, warning, and danger only for their semantic meanings. Pair color with text or an accessible label.
- **Overlays:** Use HeroUI `Modal`, `Popover`, `Dropdown`, and `Tooltip` components so focus management, dismissal, and keyboard behavior remain accessible.
- **Compound components:** Compose exported parts instead of replacing component behavior with custom divs. Preserve labels, roles, and keyboard interactions.
- **Deck showcase (signature move, #49):** A Colección is shown one Serie per screen, the same on the owner's page and the shared link (`src/components/collection-showcase.tsx`). Each card is forced to `dark` and paints its own cover behind itself, blurred under a `background` veil (65 % → 90 %; with a pure white cover, the 90 % white type over the top of the veil gives 5.6:1), so white type keeps AA over any cover in either mode. The card carries the position «01 / 12», the cover at 2:3, the «Capítulo N» chip and the title clamped to 3 lines. Native horizontal scroll with snap moves between cards; a thumbnail strip below is the index: the first card in view is `aria-current`, the others in view are brightened. The cover inside the card carries its own shadow (`0 10px 28px rgb(0 0 0 / 0.45)`), because the forced dark mode removes `shadow-surface`. Arrows appear only with a fine pointer; «Desliza →» only on the first card with a coarse pointer. Use the deck only for a Colección; lists that are worked on (the edit mode, Seguimientos) stay compact.
- **Colección edit mode:** A sticky bar holds the save status («Los cambios se guardan solos» → «Guardando…» → «Guardado», crossfaded with 2px blur) and «Listo», which lands exactly where «Editar» was; its top padding scrolls away (negative `top`) and it gains its separator only once stuck. That separator is a scroll-timeline animation whose range starts where the app bar leaves the viewport — 53px below `sm`, 57px from `sm` up (`globals.css`). Change the app bar's height and that range has to move with it. The name is the title itself: a transparent field at `text-3xl` with a dashed underline that measures the name (`field-sizing: content`). On `lg` the Catalog search is a sticky right column beside the list. The list is one grouped surface with hairline separators: grip, «01» position, 40px 2:3 thumb, title, icon-only «Quitar». Removing folds the row (grid rows 1fr → 0fr, 200ms) at once and adding unfolds it at the end; both run ahead of the server, which still orders the writes. Errors go out as Toasts.
- **Cover card:** A Serie in the Catálogo, «Continúa leyendo» and Seguimientos is its cover, whole, with the text below it on the page (`src/components/cover-card.tsx`). No panel, no text and no fade over the art: most covers carry their own lettering down to the bottom edge. The box is 7:12, the ratio of 9 out of 10 Olympus covers; at 2:3 the lettering was cut. The color comes from the cover's own shadow: the same image, blurred and offset down, at 45 % opacity. A 1px inset `foreground/10` hairline keeps white covers off the canvas. Caption order and weight: title (600, 2 lines), «Capítulo N» (500) with its date or page in `muted`, and «Cómic · estado» in `muted`. In «Recomendadas», a last `muted` line (2 lines max) says why the Serie is there. With a black cover in light mode the text over the shadow measures 4.75:1 or more. The progress bar sits right under the cover. With a fine pointer the cover rises 4px and its shadow grows to 80 % (200 ms); a press scales the card to 0.98 (160 ms); the focus ring goes around the cover. «Cómic» is fixed text because Olympus does not send manhwa/manga/manhua (decided by the user, 2026-12-25).
- **Descargas:** Its own screen (`/descargas`, «‹ Biblioteca»), a shelf to read from offline. One surface per Serie, a `Disclosure` that opens into its Capítulos in reading order. The whole row is the link to the reader and fills with `default` while pressed. A row names only what is exceptional (a state other than ready, «Automática», «Leído»); a Leído Capítulo also drops to `muted`. Delete is never visible on the row: it lives in the row's «⋮» menu, which reads «Cancelar» while the Capítulo is pending or downloading. Deleting a manual Descarga is confirmed; an automatic one is not. Biblioteca keeps a one-line summary card with the count and the size.
- **Serie page:** One screen with three tabs, Capítulos, Comentarios and Ficha, always at the top (`src/components/series-tabs.tsx`). Below `lg` the header is the cover (7rem), title and actions, centred; once it scrolls away, the tab bar gains a row with the small cover, the title and the same reading button. On `lg` the cover and the actions stay fixed in the left column. The cover never shows wider than 230px, its real width. The first two tabs carry their count (nothing at zero). The tab lives in the hash, so `#comentarios`, `#comentario-<id>` and `#ficha` open theirs; Comentarios stays mounted after the first visit so a draft survives. Changing tab with the bar at the top leaves it there and each tab remembers its place. The primary button follows the «Continúa leyendo» rule: «Empezar a leer», «Continuar · Cap. N» or, up to date, «Último · Cap. N».
- **Serie color:** The cover, blurred, sits fixed behind the whole page (`.serie-wash`) and is its only color; controls stay monochrome. While a Serie page is on screen, `body` turns the surface, field, default, border and muted tokens into translucent layers of white or `foreground`, so HeroUI components pick them up without extra classes, also in menus and dialogs, which open outside `.serie`. No black or white slab may sit on the wash: the stuck tab bar repeats the same fixed wash clipped to its box, and menus, popovers, tooltips and toasts are a 90 % `overlay` glass that amplifies the color behind it (over pure white or black, «Eliminar» stays at 4:1 and the rest at 8:1 or more). Dialogs stay solid: they already dim the page, and their backdrop fades in with `opacity`, which delays the blur. `--cover-gain` and `--veil` go together: with pure white, black, yellow and blue covers the text stays at 5:1 or more in both modes. Measure again before changing either.
- **Chapter ranges:** Capítulos are grouped by number in ranges of 50 (`src/lib/tramos.ts`), newest first; there are no ranges at 50 or fewer. The page opens on the range the Usuario is in, whose tile carries a 2px accent outline and «Vas aquí». «Ir al n.º» searches every range, and Enter opens the match. Order and range live in the URL. Tiles of past years say «abr ’23». Changing range is instant, without animation.
- **Mini-deck:** A Colección in a grid or a list is its first cover in front with up to two more behind, offset up and right, without rotation (`src/components/mini-deck.tsx`). Its box is 2:3. An empty Colección is a dashed outline.
- **Hilo (Comentarios):** Every Comentario has one action row and only one: ❤️, the other Reacciones someone used, «Más Reacciones», «Responder», and «⋯», which holds Editar, Reportar, Ocultar and Eliminar. Emoji and attached images are the only color; the heart nobody has pressed is an outline SVG, and the own Reacción takes the 1px inset accent hairline plus weight. A Reacción just given pops once and releases a hairline ring. The thread line starts at the avatar and is itself the fold button (`.comment*` in `globals.css`); folding hides the branch without unmounting it. The thread bar shows all five Reacciones with name and count, always, and each cell fills from the bottom with its share of the votes (`.reaction-share`). What the reader has just published enters from the box and leaves a wash that fades in 1.8 s. Text taller than 26rem is cut at 20rem with a mask and «Leer más».
- **Spoiler:** A covered spoiler is a solid `foreground` bar labelled «Spoiler», the same over text and over an image. Uncovering text withdraws the ink in reading order (`.spoiler-ink`, 520 ms): text and ink share one color, so the words appear where the ink leaves. Uncovered text keeps a `surface-tertiary` background, which is why a Mención is marked by weight only.
- **Comment editor:** One box for comment, reply and edit (`src/components/comment-editor.tsx`): one line at rest, and on touch it grows and shows its tools inside; after publishing it closes again and drops the focus, so the phone keyboard leaves and the new Comentario is in view. While open it keeps its own bottom edge above the fold and the keyboard. It is a plain `textarea` until the rich editor (`src/lib/comment-rich-text.ts`, ~110 kB gzipped, loaded with `import()` on focus) takes its place. Formatting looks the same while writing and once published. Every tool has a `Tooltip` with its shortcut, and «Spoiler» also shows its name when it fits. Tool buttons must not take focus: cancel `mousedown` in the capture phase, because React Aria stops it from bubbling; otherwise each press closes the phone keyboard. The counter appears at 200 characters left. Signed out, the same box is a link to Entrar that returns to the Hilo.
- **Image viewer:** An attached image opens in a full-screen `Modal`, always `dark`, with the picture, its author and «Cerrar». The picture travels from its thumbnail and back (Web Animations, 320 ms in, 260 ms out, interruptible) while only the backdrop fades. Tap zooms 2.5× at that point and native scroll pans; pinch is the browser's; a finger drag up or down lightens the backdrop and closes it. A strip (taller than 1.8× its width) fills the width and is read by scrolling. Do not use the View Transitions API here: HeroUI sets `view-transition-name: none` on `:root`, and Chrome paints a fixed backdrop empty when the page is scrolled far down.
- **Loading a Hilo:** Nothing moves when data arrives: the thread bar and the box have skeletons of their final height and every image reserves its place from `width` and `height`.

## Interaction

- Use HeroUI and React Aria states, including `data-hovered`, `data-pressed`, `data-focus-visible`, `data-disabled`, and `data-invalid`.
- Every interactive element needs a visible focus indicator. The default focus color is the accent, with a 2px ring offset.
- The default disabled opacity is `0.5`; disabled controls use a not-allowed cursor.
- A write that fails never fails silently: Seguir, Leído and the like answer with a danger Toast that names the problem and the recovery («No se pudo guardar el cambio. Inténtalo de nuevo.», or «No se pudo seguir la Serie. Inténtalo de nuevo.» when following), and the page still refreshes from the server so the control shows the real state.
- A screen that cannot load names the cause and the way out. The reader tells «No se pudo cargar el Capítulo» (online) apart from «Sin conexión y este Capítulo no está descargado» (offline), and the offline case adds an «Abrir Descargas» link (to `/descargas`) next to «Volver a la Serie».
- `ghost` buttons paint no keyboard focus ring in HeroUI, so every bar that holds them restores it: `.nh-bar` for the app bar and `.reader-bar` for the reader bar share one 2px `--focus` outline with a 2px offset (`globals.css`).
- A target smaller than 44px keeps its visual size and grows its hit area with a transparent `after:` inset (the chapter menu's 24px «⋮» button extends 10px each way and reaches 44px).
- Use motion to clarify state changes, not as decoration. Respect reduced-motion preferences.
- Keep icon-only and touch controls large enough to target and give them accessible labels.
- Icons are inline SVG, not a library: `viewBox="0 0 24 24"`, `stroke="currentColor"` at `1.75`, round caps and joins, `aria-hidden="true"` beside the label (the header chevron sets the convention). A filled glyph is the exception and only for a play triangle. The Serie action row sizes them once in `globals.css` (`.serie-actions`, 17.6px); everywhere else HeroUI's own button rule sizes them.

## Do

- Use HeroUI components and their documented variants before writing custom primitives.
- Use semantic tokens as implementation handles and raw values only for reference or migration.
- Use the same token in light and dark modes and let CSS resolve the current value.
- Establish hierarchy with content order, spacing, type, and surface level.
- Reserve accent for meaningful emphasis and keep status colors semantic.
- Use separators sparingly; prefer spacing for ordinary grouping.
- Keep active, selected, loading, invalid, and disabled states visible and accessible.

## Don't

- Don't hardcode colors, shadows, radii, or spacing when a HeroUI token or Tailwind utility exists.
- Don't use raw neutral palette classes such as `gray-*` where a semantic surface or content token applies.
- Don't use color alone to communicate state or hierarchy.
- Don't mix unrelated radius, padding, or elevation systems in one view.
- Don't make static content look interactive with hover or pressed effects.
- Don't overuse cards, borders, badges, icons, accent color, or nested heavy surfaces.
- Don't bypass HeroUI interaction behavior with inaccessible custom markup.

## Source of Truth

- Applied theme: `src/app/globals.css` (Uber preset, exported with the Theme Builder's own generator, plus the AA overrides above)
- Theme Builder: https://heroui.com/themes
- Default theme variables (derived tokens the preset does not set): https://github.com/heroui-inc/heroui/blob/v3/packages/styles/themes/default/variables.css
- Tailwind token mappings: https://github.com/heroui-inc/heroui/blob/v3/packages/styles/themes/shared/theme.css
- Component documentation: https://heroui.com/docs/react/components
- Colors: https://heroui.com/docs/react/getting-started/colors
- Theming: https://heroui.com/docs/react/getting-started/theming
- Design principles: https://heroui.com/docs/react/getting-started/design-principles

When this file and the current package disagree, follow the installed HeroUI version and its theme CSS.
