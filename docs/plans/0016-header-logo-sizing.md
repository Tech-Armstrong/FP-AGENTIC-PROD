# Plan 0016 — Header: right-size the logo and title

- **Status:** executed (by Claude Code at the user's request, not Cursor)
- **Branch / PR:** `ui/header-logo-sizing` (branch from `main`)
- **Owner:** Claude Code (planner)

## Revision (supersedes steps 3–4 and the "Replacing the logo asset" out-of-scope note)
The user supplied an SVG logo (no background). Implemented instead of the PNG + white dark-mode chip:
- `public/armstrong-invest-logo.svg` — create: the supplied file, unchanged (wordmark `#02025c`).
- `public/armstrong-invest-logo-dark.svg` — create: same file with `.cls-7` fill `#f1f5f9`
  (the dark-theme `--heading`), so the wordmark reads on the dark header.
- `components/Header.tsx` — the logo is a `<span role="img" aria-label="Armstrong Invest">` holding
  both images (`alt=""`): light one `h-9 w-auto sm:h-10 dark:hidden`, dark one
  `hidden h-9 w-auto sm:h-10 dark:block`. No chip. 40px tall from `sm` up (≈241px wide).
- `components/__tests__/Header.test.tsx` — edit: find the logo by role/name and assert both SVG srcs.
- `public/armstrong-invest-logo.png` is no longer referenced by the app; left in place.

## Goal
Shrink the navbar logo and the "Investor workspace / Client Dashboard" title block so the header reads
as a slim, balanced app bar instead of a banner, and keep the logo legible in dark mode.

## Context & rationale
- `components/Header.tsx` renders `public/armstrong-invest-logo.png` (1200×219, mark + "ARMSTRONG
  INVEST" + tagline "Research that Empowers") at `h-16` / `sm:h-[4.5rem]` (64–72px tall, capped at
  400px wide). With `py-3` the bar is ~90px tall: the logo dominates and the title block beside it
  looks undersized next to it.
- Typical app bars are 56–64px tall with a 32–44px logo. At 44px tall the logo is ~240px wide; the
  wordmark stays crisp, while the tagline becomes small (~7–8px) — acceptable because the footer
  already prints "Research that Empowers". A tagline-free logo file would be better still (see Out of
  scope).
- Dark mode: `--surface` is `#1a2029` in `.dark`, and the logo's navy wordmark (≈`#13135e`) is nearly
  invisible on it. The PNG can't be recoloured with CSS without also changing the green/blue mark, so
  in dark mode the logo sits on a small white rounded chip.

## Affected files
- `components/Header.tsx` — edit
- `components/__tests__/Header.test.tsx` — no change expected (alt text and src stay the same); run it

## Implementation steps
All in `components/Header.tsx`, function `Header`. Class strings below are the full replacement value.

1. Inner container `<div>` (currently `mx-auto flex max-w-[90rem] items-center justify-between gap-6 px-5 py-3 sm:px-8 lg:px-10`):
   → `mx-auto flex h-16 max-w-[90rem] items-center justify-between gap-4 px-5 sm:px-8 lg:px-10`
   (fixed 64px bar; drop `py-3`).
2. Left group `<div>` (currently `flex min-w-0 items-center gap-5`):
   → `flex min-w-0 items-center gap-4`
3. Logo wrapper `<div>` (currently `shrink-0 rounded-[length:var(--radius-control)] bg-surface`):
   → `shrink-0 rounded-[length:var(--radius-control)] dark:bg-white dark:px-2 dark:py-1`
   (transparent in light mode; white chip in dark mode so the navy wordmark stays readable).
4. `<Image>`: keep `src`, `alt`, `width={1200}`, `height={219}`, `priority`. Replace `className`
   (currently `h-16 w-auto max-w-[min(400px,48vw)] object-contain object-left sm:h-[4.5rem]`):
   → `h-9 w-auto object-contain object-left sm:h-11 dark:h-8 sm:dark:h-10`
   (light: 36px on mobile ≈ 197px wide, 44px from `sm` up ≈ 241px wide; dark: 4px shorter, because
   the chip adds 8px of padding and must stay inside the 64px bar. The `max-w` cap is no longer needed).
5. Title block `<div>` (currently `hidden min-w-0 border-l border-border pl-5 sm:block`):
   → `hidden min-w-0 border-l border-border pl-4 md:block`
   (hide below `md` so the title doesn't crowd the logo on narrow screens).
6. Eyebrow `<p>` (currently `text-micro text-xs font-medium uppercase tracking-widest`):
   → `text-micro text-[10px] font-medium uppercase leading-none tracking-[0.14em]`
7. `<h1>` (currently `text-base font-semibold text-heading sm:text-lg`):
   → `mt-1 text-[15px] font-semibold leading-tight text-heading`
8. Leave the `<header>` element's classes and `<ThemeToggle />` unchanged.

## Contract / interface changes
None.

## Env / ports touched
None. Frontend only (port 3000).

## Acceptance criteria & how to verify
Run `npm run dev` and open http://localhost:3000:
- Header bar is 64px tall at every width (DevTools → inspect `<header>`).
- Logo is 44px tall at ≥640px wide and 36px below; "ARMSTRONG INVEST" is crisp, not blurry.
- At ≥768px the title block shows beside the logo, separated by the divider, vertically centred with
  the logo; below 768px only the logo and the theme toggle show, with no wrapping or overflow at 360px.
- Toggle dark mode: the logo sits on a white rounded chip and the wordmark is clearly readable; the
  chip doesn't touch the top or bottom edge of the bar.
- Light mode: no visible box around the logo.

## Tests
`npx vitest run components/__tests__/Header.test.tsx` — must still pass unchanged. Visual checks are
manual (no visual-regression setup in the repo).

## Risks & rollback
Low. Pure className changes in one component; revert the commit to roll back.

## Out of scope
- Replacing the logo asset. Follow-up (needs the user): a logo file without the tagline, or an SVG,
  would let the wordmark be larger at the same bar height. Don't crop or edit the PNG in this plan.
- Footer, sidebar, `ThemeToggle`, colours/theme tokens in `app/globals.css`, `app/page.tsx` layout.

## Docs to update
None — no architecture change.
