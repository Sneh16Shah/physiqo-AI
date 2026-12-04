# Make authenticated shell usable on mobile viewports

Written against: a371198

## Evidence chain

- Surface: Protected app chrome at `frontend/src/components/AppLayout.tsx` (wired in `frontend/src/routes.tsx`); pages such as `frontend/src/features/dashboard/DashboardPage.tsx` already use `sm:` / `md:` / `lg:` layouts
- Problem: Live shell always renders a fixed `w-64` sidebar with no drawer, overlay, or breakpoint hide. On narrow viewports the sidebar consumes most of the width while page content expects responsive grids.
- Design evidence: Same product task family shows responsive page layouts (`DashboardPage` header `flex-col sm:flex-row`, stats `grid-cols-1 md:grid-cols-2 lg:grid-cols-4`) but shell has no matching mobile branch. Unused `frontend/src/components/layout/Sidebar.tsx` already owns collapsible width behavior and `nav-link` / `nav-link-active` utilities in `frontend/src/index.css`.
- Owner: `frontend/src/components/AppLayout.tsx`
- Scope and affected surfaces: All protected routes under `AppLayout`; nav label list currently duplicated vs unused `Sidebar.tsx`
- Uncertainty: Whether to retire `AppShell`/`Sidebar` after wiring mobile behavior into `AppLayout`, or migrate routes to `AppShell` — prefer extending live `AppLayout` to avoid route churn.

## Design decision

Add a mobile-first chrome pattern to the live shell: below `md`, hide the persistent sidebar; show a top bar with menu control that opens an off-canvas nav (overlay + slide-in panel) using the same nav items. At `md` and up, keep the current sidebar. Reuse `nav-link` / `nav-link-active` from `index.css` for active/hover so shell styling matches the defined component utilities.

## Reuse

- `nav-link`, `nav-link-active` in `frontend/src/index.css`
- Nav destinations from `AppLayout` `navItems` (keep Profile + Logout in footer)
- Exemplar for collapse/toggle UX: `frontend/src/components/layout/Sidebar.tsx` (width toggle only — adapt for off-canvas, do not switch routes to unused `AppShell`)

## Changes

1. `frontend/src/components/AppLayout.tsx`
   - Change: Introduce `mobileNavOpen` state. Structure: (a) desktop `aside` with `hidden md:flex`; (b) mobile header row inside main with hamburger + brand + `NotificationBell`; (c) when open, fixed overlay + left drawer containing the same links, profile, logout; close on route change and overlay click. Keep desktop sticky header behavior.
   - Preserve: Routes, auth logout, profile link, notification bell, nav destinations.
   - Verify: At &lt;768px sidebar is not persistently visible; menu opens/closes; at ≥768px sidebar remains.

2. `frontend/src/index.css` (only if needed)
   - Change: Ensure `.nav-link-active` works without requiring `border-l` layout breakage in drawer (keep existing utilities; adjust AppLayout markup to `flex` items as utilities expect).
   - Preserve: Existing utility names.
   - Verify: Active route uses brand-tinted nav style on both desktop and drawer.

## Scope

- Inherit: All pages rendered via `Outlet` in `AppLayout`
- Verify: Dashboard, Nutrition, Workouts, Body Comp, Products, Profile on 375px and 1280px widths
- Exclude: Rewriting feature page internals; migrating to unused `AppShell` unless required; bottom-tab redesign

## Validation

- Product: Authenticated user can navigate all primary sections on phone-width viewport without horizontal squeeze from a permanent sidebar
- Interface: `/`, `/nutrition`, `/workouts` at 375px and 1024px; open/close drawer; active link highlight; logout still works
- System: No second parallel shell introduced; `AppShell` remains unused or documented as legacy — do not wire both
- Repository: `cd frontend && npm run build` → succeeds

## Stop conditions

- Stop if product decides to replace `AppLayout` with `AppShell` wholesale (reconcile this plan first).
- Stop if nav IA changes (new top-level sections) before chrome work lands.

## Design documentation

- After acceptance: Record “Authenticated shell: persistent sidebar from `md` up; off-canvas drawer below `md`” in a short `frontend/DESIGN.md` if the team wants a living design source; otherwise none.
