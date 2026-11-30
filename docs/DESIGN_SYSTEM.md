# INTIVA v2 — Luxury Soft-Ambient Spatial Design System (Phase 4)

## 1. Visual Direction
**Luxury Soft-Ambient Spatial-Fintech Workspace (inspired by Tessera).** Ultra-clean, generous breathing room, weightless frosted white surfaces floating over a subtle multi-radial ambient mesh canvas, tactile pill controls, bold hero gradient KPI tiles with custom inline SVG micro-visualizations, and strict numeric alignment.

## 2. Typography & Numeric Precision
- **Primary UI & Display Font:** `Plus Jakarta Sans` (weights `400`, `500`, `600`, `700`) — greetings, headings, navigation pills, labels, and body copy.
- **Data / Numeric Font:** `JetBrains Mono` (weights `400`, `500`, `600`, `700`) — MANDATORY with `font-variant-numeric: tabular-nums` for all hero KPI figures, IDR currency (`Rp 45.000.000`), net areas (`124.5 m²`), percentages (`83.3%`), unit codes (`GKP-L2-04`), dates, and countdowns.
- **Type Scale:**
  - Greeting / Page Hero Title: `28px–32px` (`30px` default) / `font-semibold` / `tracking-[-0.03em]` / `leading-[1.2]`
  - Section / Card Title: `16px` / `font-semibold` / `tracking-[-0.015em]` / `leading-6`
  - Body / Table Cell: `14px` / `leading-6` (`24px`)
  - Micro Label / Table Header: `11px` / `font-semibold` / `uppercase` / `tracking-[0.06em]` / `text-[var(--text-muted)]`

## 3. Exact Color Tokens & Ambient Mesh Canvas
Defined as CSS custom properties in `apps/web/src/styles/globals.css`:

### Neutrals & Ambient Wash
- `--ink`: `#0E0F12` (Primary ink, active navigation pill, primary CTA surface)
- `--canvas`: `#F2F2EF` (Warm architectural stone-ivory base canvas)
- `--ambient-mint`: `#D6F1E0` (Top-right soft radial wash)
- `--ambient-lilac`: `#EBDDF6` (Bottom-left soft radial wash)
- `--ambient-mist`: `#DCE3F3` (Bottom-right soft radial wash)

### Hero Accent Primitives & Gradients
- `--emerald`: `#18C964` (Collected Revenue / Available Space)
- `--cobalt`: `#2E5BFF` (Portfolio Occupancy / Active Selection)
- `--magenta`: `#C02FD8` (Risk & Renewal Watch / Maintenance Accent)
- `--night`: `#0E0F12` (Active Contract Value / Ink Surface)

### Frosted Glass Surface Rules
- **Ambient Backdrop:** Fixed multi-radial mesh over `--canvas` (`#F2F2EF`) blending `--ambient-mint` (top-right), `--ambient-lilac` (bottom-left), and `--ambient-mist` (bottom-right) at subtle opacity so content stays effortlessly legible.
- **Floating Cards & Panels:** `bg-white/88 backdrop-blur-md border border-black/[0.06] shadow-[0_8px_30px_rgba(14,15,18,0.04)]`.
- **Floating Map Overlays & Command Palette:** `bg-white/90 backdrop-blur-xl border border-black/[0.08] shadow-[0_16px_48px_rgba(14,15,18,0.10)]`.

## 4. Synced Map & Semantic Status Tokens (1:1 UI ↔ MapLibre / SVG)
Exported from `packages/shared/src/tokens/status.ts` so UI pill badges, MapLibre GL layers, and indoor SVG polygons NEVER diverge:

| Status Key | UI Pill Badge (Bg / Text / Border) | Map & SVG Fill (`0.35` Opacity) | Map & SVG Stroke (`2px`) |
|---|---|---|---|
| `AVAILABLE` | `#ECFDF5` / `#0E793C` / `#A7F3D0` | `#18C964` (Emerald) | `#12A150` |
| `OCCUPIED` | `#EDF2FF` / `#1E44D8` / `#C5D4FF` | `#2E5BFF` (Cobalt) | `#1E44D8` |
| `EXPIRING_SOON` (0–30d) | `#FFFBEB` / `#B45309` / `#FDE68A` | `#F59E0B` (Amber) | `#D97706` |
| `MAINTENANCE` | `#FDF2FF` / `#9B1FB2` / `#F3D0FA` | `#C02FD8` (Magenta) | `#9B1FB2` |
| `RETIRED` / `INACTIVE` | `#F1F5F9` / `#475569` / `#CBD5E1` | `#94A3B8` (Slate) | `#64748B` |

*(Commercial overdue/terminated/danger alerts use crisp Rose `#EF4444` / `#FEF2F2` / `#B91C1C` / `#FECACA`.)*

## 5. Grid, Navigation & Shape Discipline
- **Responsive Layout:** 12-column bento grid (`grid-cols-12`), `24px` (`gap-6`) gutters, `32px` (`p-6 lg:p-8`) outer page margins.
- **Container Radius:** **`rounded-[20px]`** across all cards, bento panels, floating drawers, modals, and the `Cmd+K` Command Palette.
- **Control Radius:** **`rounded-full`** (fully round pills) across all buttons, navigation pills, search inputs, selects, filter tabs, and status badges. Standard interactive height: `h-10` (`40px`); compact table actions: `h-8` (`32px`).
- **Navigation Shell (`AppShell.tsx`):**
  - **Top Pill Bar (`h-[72px]`):** Left brand mark (`INTIVA v2`) + operator avatar; Center floating frosted pill bar (`Dashboard`, `Spatial Map`, `Assets`, `Commercial` menu, `Onboarding`, `Accounts` — scoped strictly by RBAC role, with active item rendered as `#0E0F12` solid Ink pill with Framer Motion `layoutId`); Right `Search or jump... ⌘K` pill trigger, circular Notifications Bell, and Profile/Sign-out controls.
  - **Slim Left Floating Icon Rail (`w-14`, desktop):** Weightless vertical white pill (`rounded-full bg-white/85 backdrop-blur-md`) with quick-jump module icons (`#0E0F12` active circle).
- **Dual-Mode `/map` Workspace:** `h-[calc(100vh-88px)]` framed in a `rounded-[20px]` spatial canvas below the top bar with `20px` edge-inset frosted pill controls and a `460px` floating `AssetInspectorDrawer`.
- **Airy Data Tables:** `rounded-[20px]` frosted white cards, `py-4 px-5` cell padding, `min-h-[58px]` rows, `14px` text, subtle `border-black/[0.05]` dividers, and zero horizontal clipping on `1366px–1440px` viewports.

## 6. Motion & Command Palette (`Cmd+K`)
- **Easing & Timing:** Crisp spatial cubic-bezier `[0.16, 1, 0.3, 1]` (`duration: 0.2s`) for page entry transitions, pill `layoutId` glides, and drawer slides.
- **Global Command Palette (`⌘K` / `Ctrl+K`):** Keyboard-first (`↑`/`↓`/`Enter`/`Esc`) frosted `rounded-[20px]` palette supporting instant route jumping and live role-scoped search across Assets (deep-linking directly to `/map` Mode 2), Tenants, and Contracts.
