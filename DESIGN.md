# Gateway Gas — Design System (`DESIGN.md`)

## Surface Mode & Scene
- **Mode:** Operate (multi-branch LPG station POS, dispatch, stock, and management portal).
- **Lighting:** Light-only (`color-scheme: light`, Tailwind `darkMode: 'class'`). Designed for outdoor sunlight legibility at cylinder cages and high-speed counter cashiering.
- **Locale:** English (`en`) and Kiswahili (`sw`), synced via `gwg_locale`.

## Color & Token Architecture

CSS custom properties live in `src/app/globals.css` (`:root`) and map into Tailwind in `tailwind.config.ts`:

| Token | Value | Role |
|---|---|---|
| `--surface-canvas` / `bg-surface-canvas` | `#f8fafc` | Page canvas |
| `--surface-card` / `bg-surface-card` | `#ffffff` | Panels, tables, KPI tiles |
| `--surface-subtle` / `bg-surface-subtle` | `#f1f5f9` | Table headers, secondary fills |
| `--surface-inverse` / `bg-surface-inverse` | `#0f172a` | High-contrast hero/desk header bands |
| `--text-primary` | `#0f172a` | Headings, primary figures |
| `--text-secondary` | `#334155` | Body copy, subtitles |
| `--text-muted` | `#475569` | Secondary metadata (WCAG AA on light surfaces) |
| `--border-default` | `#e2e8f0` | Card and table borders |
| `--border-subtle` | `#f1f5f9` | Row dividers |
| `--brand-primary` / `brand-700` | `#c2410c` | Primary CTA fill (`5.18:1` contrast with white text) |
| `--brand-primary-hover` / `brand-800` | `#9a3412` | Primary CTA hover |
| `--brand-accent` / `brand-600` | `#ea580c` | Focus rings, active icons, brand mark |
| `--brand-soft` / `brand-50` | `#fff7ed` | Active nav tint & selection highlights |
| `--chart-grid` | `#e2e8f0` | Chart gridlines |
| `--chart-axis` | `#475569` | Chart axis tick labels |
| `--chart-threshold` | `#94a3b8` | Reorder threshold reference bars (paired with `#64748b` stroke) |

### Branch & Series Colors (`src/components/charts/chart-theme.ts`)
- Keyed by stable branch `code` (`NXG-01`, `LVN-02`, `JMH-03`, `KLH-04`) with a deterministic hash fallback for new branches rather than raw UUIDs or array indices.

## Typography
- **Sans:** `Plus Jakarta Sans` (`--font-sans`), weights `400`, `500`, `600`, `700`.
- **Mono:** `JetBrains Mono` (`--font-mono`), weights `500`, `600` (codes, numbers, IDs).
- **Numerals:** Use `tabular-nums` on all KES currency amounts, counts, percentages, and stock tables.
- **Mobile Input Floor:** Form controls (`<input>`, `<select>`, `<textarea>`) must render at `>= 16px` (`text-base`) on `<640px` viewports to prevent iOS Safari auto-zoom.

## Touch Targets, Semantics & Motion
- **Touch targets:** Interactive controls must be `>= 44×44px` on touch viewports (`min-h-[44px]`), allowing compact `sm:min-h-[36px]` density at `>=640px` where appropriate.
- **Landmarks & Links:** One `<main id="main-content">` in `src/app/layout.tsx` paired with a skip-to-content link. Never nest `<Button>` inside `<Link>` — apply `buttonClasses()` directly on `<Link>`.
- **Dialogs & Menus:** Trap Tab focus, support `Escape`, and restore trigger focus via `useModalDialog`.
- **Reduced motion:** Under `@media (prefers-reduced-motion: reduce)`, animations settle calmly (no `0.01ms` transition kills), spinners stop spinning, and Recharts series disable entry animation via `useReducedMotion()`.
