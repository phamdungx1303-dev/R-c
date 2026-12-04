# Design System Master: WasteVision AI

Generated using `ui-ux-pro-max` CLI (`sustainability environmental monitoring dashboard` + `sustainability green eco climate tech` + `dashboard technical modern clean` + `real-time analytics dashboard` + `dashboard accessibility keyboard focus`).

## Visual Direction
- **Pattern:** Real-Time / Operations Dashboard + Data-Dense Analytics
- **Modes:** Dual theme — Dark Operations Mode (default) and Light Eco-Tech Mode
- **Dials:** Variance 6/10 (Balanced Modern), Motion 4/10 (Subtle Standard, `prefers-reduced-motion` compliant), Density 7/10 (High-clarity operational density)

## Color Tokens
### Dark Operations Mode (Default)
- Background: `#0B1220`
- Surface / Card: `#111A2E`
- Elevated / Subtle Surface: `#17233B`
- Foreground Primary: `#F8FAFC`
- Foreground Secondary: `#CBD5E1`
- Foreground Muted: `#94A3B8`
- Primary / Status Accent: `#10B981` (Hover `#059669`, Glow `#22C55E`)
- Border: `rgba(148, 163, 184, 0.16)`
- Destructive: `#EF4444`

### Light Eco-Tech Mode
- Background: `#F2F7F5`
- Surface / Card: `#FFFFFF`
- Elevated / Subtle Surface: `#F7FBF9`
- Foreground Primary: `#0B241C`
- Foreground Secondary: `#335046`
- Foreground Muted: `#526E63`
- Primary / Status Accent: `#059669` (Hover `#047857`)
- Border: `#D9E6E0`
- Destructive: `#DC2626`

### Waste Group Semantics
- Recyclable (`recyclable`): `#0EA5E9` / `#38BDF8`
- Organic (`organic`): `#10B981` / `#34D399`
- Hazardous (`hazardous`): `#EF4444` / `#F87171`
- Residual (`residual`): `#64748B` / `#94A3B8`

## Typography
- **UI & Headings (Vietnamese-optimized):** `Be Vietnam Pro`, system sans-serif
- **Technical Data & Telemetry:** `Fira Code`, monospace (`font-variant-numeric: tabular-nums`)

## Accessibility & UX Contracts
- Zero emoji icons; uniform 1.75px vector SVG icons (`aria-hidden="true"` when decorative).
- Native `<button>` controls with `aria-pressed` / `aria-selected` for interactive chips, tabs, and chart legend controls.
- Visible `:focus-visible` outlines and `scroll-padding-top` to prevent sticky header obscuring focus.
- Respect `@media (prefers-reduced-motion: reduce)` across all animations and pulses.
- Responsive breakpoints verified at `375px`, `768px`, `1024px`, `1440px`.
