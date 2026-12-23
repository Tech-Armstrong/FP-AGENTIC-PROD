# Plan 0017 — Clean page load + brand colour palette from the logo

- **Status:** executed (by Claude Code at the user's request, not Cursor)
- **Branch / PR:** `ui/header-logo-sizing` (shared with plan 0016)
- **Owner:** Claude Code (planner)

## Goal
Make the dashboard load cleanly (no floating dev widgets, no chat panel covering a third of the
screen) and recolour the whole site from the Armstrong Invest logo, so it reads as one calm,
professional product in light and dark mode.

## What changed

### Page load (`app/layout.tsx`, `app/page.tsx`, `app/globals.css`)
- `<CopilotKit enableInspector={false}>`: CopilotKit ≥1.57 shows its developer Inspector (a
  draggable black button plus a "CopilotKit 2.0" tooltip, top-right) on `localhost` by default, and
  it requested `/api/copilotkit/threads`, which 404'd and lit the Next.js "1 Issue" badge.
  `showDevConsole={false}` does **not** turn the Inspector off.
- `<CopilotSidebar defaultOpen={false}>`: the FP Assistant starts closed and opens from the round
  button bottom-right. Revert to `defaultOpen` if advisors want it open on load.
- `.copilotKitSidebar .copilotKitWindow:not(.open) { box-shadow: none }`: the closed sidebar is
  only translated off-screen, so its shadow drew a grey strip down the right edge.
- `<main>` and the footer use the header's container (`max-w-[90rem] px-5 sm:px-8 lg:px-10`), so
  content lines up with the logo.
- `app/icon.svg`: tab icon = the logo mark only (also removes the `/favicon.ico` 404).

### CopilotKit colours actually apply now
`@copilotkit/react-ui/styles.css` is imported after `globals.css` and sets the same
`--copilot-kit-*` variables on `:root` and `html[style*="color-scheme: dark"]`, so the app's
values were silently ignored (the chat was library-default black). The app's blocks are now
`html:root { … }` and `:root.dark { … }`, which outrank the library's selectors. Keep these
selectors if you edit those blocks.

### Palette (`app/globals.css`, `@theme`)
Exact logo colours (from `public/armstrong-invest-logo.svg`):

| Role | Logo colour | Scale step |
|---|---|---|
| Navy (wordmark) | `#02025c` | `navy-900` |
| Blue (mark) | `#0a8ac4` → `#046696` | `blue-500` → `blue-700` |
| Green (arrows) | `#75cf51` → `#1f7836` | `green-400` → `green-700` |
| Grey (mark) | `#7b7a7f` → `#ded8dd` | folded into the navy-tinted neutral `ink-*` |

Tailwind's stock families are remapped onto these scales, so existing classes needed no edits:
`gray/slate/zinc/neutral/stone → ink`, `blue/sky/cyan → blue`,
`emerald/green/teal/lime → green`, `indigo/violet/purple → navy`.
`amber/orange/red/rose/yellow` are left stock on purpose (warning/error meaning).

Semantic tokens:
- Light: canvas `#f6f7fa`, surface `#fff`, border `#e1e4ec`, brand/primary `#046696`, heading `#02025c`, body `#393e56`, muted `#6c7289`.
- Dark: canvas `#0b0e1e`, surface `#13172b`, raised `#1b2036`, border `#272c44`, brand `#3aaddc`, heading `#eef0f5`, body `#cbd0dc`, muted `#9ba1b4`.
- Chat (`--copilot-kit-*`) and shadcn tokens (`--primary`, `--ring`, `--border`, `--chart-1..5`, …) use the same values.
- Dark-mode logo wordmark (`public/armstrong-invest-logo-dark.svg`) is `#eef0f5`, the dark heading colour.

Hard-coded colours moved onto the palette: `FinancialPlanPanel.tsx`, `GoalOrderDialog.tsx`,
`SsyTrackerSection.tsx` (`#1a365d → navy-900`, `#2b6cb0 → blue-700`, …); the asset donut in
`ClientsDashboard.tsx` (blue = retirement, green = market, navy mid-tones = fixed/property,
grey = ESOPs); `lib/chartTools.ts` chat-chart palettes; chart tooltips in
`generative-ui/BarChart.tsx` / `PieChart.tsx`. `RealEstateTable.tsx` header/total rows now match
the other tables instead of solid black bars.

## Rules for future UI work
- Use palette classes (`navy-*`, `blue-*`, `green-*`, `ink-*`/`gray-*`) or semantic tokens
  (`bg-surface`, `text-heading`, `bg-brand`, …). No raw hex in components; add a token instead.
- Navy `#02025c` is for headings and accents, not large fills in dark mode (it disappears).
  Use `navy-500`/`navy-600` for chart fills.
- Keep amber/red for warnings, errors and negative values only.

## Verify
`npx vitest run` (149/149 passed). Manual: load http://localhost:3000 in light and dark mode,
with the chat closed and open, and with a client selected.

## Docs to update
None — styling only; no route, env var, API or workflow change.
