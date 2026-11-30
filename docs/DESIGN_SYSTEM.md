### File 2: `docs/DESIGN_SYSTEM.md`

```markdown
# INTIVA v2 — Precision UI & Spatial Design System

## 1. Visual Direction
**Architectural Swiss-Operational Aesthetic.** High information density with breathing room, razor-sharp 1px structural borders, muted neutral surfaces, and disciplined semantic color accents. Inspired by Linear, Vercel, and architectural CAD blueprints. Zero visual clutter, zero heavy drop shadows, zero glossy gradients.

## 2. Typography & Numeric Precision
- **Primary UI Font:** `Plus Jakarta Sans` (or `Inter`) — headings, labels, body.
- **Monospace / Data Font:** `JetBrains Mono` — MANDATORY for all currency (`Rp 45.000.000`), area (`124.5 m²`), unit codes (`GKP-L2-04`), dates, percentages, and countdowns.
- **Numeric Discipline:** Apply `font-variant-numeric: tabular-nums` on every table cell, KPI card, badge counter, and map tooltip so numbers align vertically.
- **Type Scale:**
  - Page Title: `20px` / `font-semibold` / `tracking-[-0.02em]`
  - Section Header: `14px` / `font-semibold` / `tracking-[-0.01em]`
  - Body / Table Cell: `13px` / `leading-5`
  - Micro Label / Table Header: `11px` / `font-medium` / `uppercase` / `tracking-[0.06em]` / `text-muted`

## 3. Surface Layering & Border Rules (Light-First Theme)
Use CSS variables in `globals.css`. Every container uses a crisp `1px solid` border instead of heavy box shadows.
- `--bg-canvas`: `#F7F8FA` (App shell background)
- `--bg-surface`: `#FFFFFF` (Cards, tables, sidebars, drawers)
- `--bg-elevated`: `#F1F3F6` (Hover rows, secondary pills, input fills)
- `--border-subtle`: `#E4E7EC` (Default 1px structural dividers & card borders)
- `--border-strong`: `#CBD5E1` (Interactive inputs, active borders)
- `--text-primary`: `#0F172A`
- `--text-secondary`: `#475569`
- `--text-muted`: `#64748B`
- `--brand-primary`: `#0F172A` (Primary actions — stark architectural ink)
- `--brand-accent`: `#2563EB` (Active selection, focus rings, map selection outline)

## 4. Semantic Status Tokens (Synced 1:1 Between UI & MapLibre GL)
Export these exact hex codes from `packages/shared/src/tokens/status.ts` so UI badges and MapLibre polygon paint layers NEVER diverge:

| Status Key | UI Badge (Bg / Text / Border) | Map Fill (Opacity 0.35) | Map Stroke (2px) |
|---|---|---|---|
| `AVAILABLE` | `#ECFDF5` / `#047857` / `#A7F3D0` | `#10B981` | `#059669` |
| `OCCUPIED` | `#EFF6FF` / `#1D4ED8` / `#BFDBFE` | `#3B82F6` | `#2563EB` |
| `EXPIRING_SOON` (0–30d) | `#FFFBEB` / `#B45309` / `#FDE68A` | `#F59E0B` | `#D97706` |
| `MAINTENANCE` | `#FEF2F2` / `#B91C1C` / `#FECACA` | `#EF4444` | `#DC2626` |
| `RETIRED` / `INACTIVE` | `#F1F5F9` / `#475569` / `#CBD5E1` | `#94A3B8` | `#64748B` |

## 5. Layout, Spacing & Radius Discipline
- **Grid:** Strict 4px base unit (`4, 8, 12, 16, 20, 24, 32`).
- **Border Radius:** Consistent architectural sharpness: `rounded-md` (`6px`) for buttons/inputs/badges, `rounded-lg` (`8px`) for cards/modals/drawers. Never mix `rounded-2xl` with sharp tables.
- **Map Workspace (`/map`):** Full-viewport split-canvas layout (`h-[calc(100vh-56px)]`):
  - Floating top-left Building & Floor Switcher pill (`backdrop-blur-md bg-white/90 border`).
  - Floating bottom-left compact Legend + Occupancy micro-bar.
  - Slide-over Right Inspector Drawer (`420px` width) when clicking any room polygon—shows unit specs, active tenant, contract countdown, and quick actions without leaving the map.

## 6. Motion & Micro-Interactions (Framer Motion)
- **Functional Only:** No decorative bounce or idle floating animations.
- **Easing:** Use crisp architectural cubic-bezier `[0.16, 1, 0.3, 1]` (`duration: 0.22s`).
- **Key Transitions:**
  - Smooth floor-switch crossfade & active pill `layoutId` indicator.
  - Slide-over Inspector Drawer (`x: 100% -> 0`) with synchronized map `flyTo` / `fitBounds` padding.
  - Subtle row hover highlight & skeleton shimmer matching exact component geometry.

## 7. Strict Anti-Patterns (Forbidden)
- No raw hex colors inside React components—always use design tokens/CSS variables.
- No heavy `shadow-xl` on standard cards; shadows are reserved strictly for floating map controls, popovers, and modals (`shadow-sm` / `shadow-md`).
- No inconsistent button heights: Standard `h-9` (`36px`), Compact/Table action `h-8` (`32px`).