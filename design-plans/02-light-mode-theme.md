# Ship a working light theme as the default product surface

Written against: a371198

## Evidence chain

- Surface: Global document theme (`frontend/index.html`, `frontend/src/index.css`, `frontend/tailwind.config.ts`) and live chrome/pages that hardcode dark-only classes (`AppLayout`, `LoginPage`, `DashboardPage`, and most feature pages)
- Problem: Tailwind is configured with `darkMode: 'class'` and `index.css` defines explicit `html:not(.dark)` date-picker styling, but `index.html` permanently sets `class="dark"` and UI layers paint with `text-white`, `bg-surface-950`, `bg-surface-900`, `border-surface-800` as if dark were the only mode. Light-mode CSS is dead; user requested light mode support.
- Design evidence: `frontend/src/index.css` lines for `html:not(.dark) input[type="date"]`; `tailwind.config.ts` `darkMode: 'class'`; opposing runtime in `index.html` (`class="dark"`) and body/`AppLayout` dark-locked classes
- Owner: Theme tokens in `tailwind.config.ts` + `index.css`; document root in `index.html`; consumers across `frontend/src/**/*.tsx`
- Scope and affected surfaces: Auth pages, `AppLayout`, dashboard, and high-traffic feature pages that hardcode `text-white` / dark surface fills
- Uncertainty: Persist theme preference (localStorage) vs light-only; prefer light default + optional dark toggle using existing `dark` class mechanism

## Design decision

Make **light the default** document theme. Keep dark as an opt-in via `html.dark` (toggle in shell header). Replace hardcoded `text-white` / near-black panel fills on the audited shell and primary pages with theme-aware classes that read correctly in both modes (e.g. `bg-surface-50 text-surface-900` in light, `dark:bg-surface-950 dark:text-surface-100`, or semantic CSS variables). Map light surfaces so `surface-*` scale remains usable: light page bg = `surface-50`/`surface-100`, elevated panels = white/`surface-50`, borders = `surface-200`.

## Reuse

- Existing `darkMode: 'class'` in `frontend/tailwind.config.ts`
- Existing light date-picker rules in `frontend/src/index.css`
- `surface` and `brand` palettes already defined in Tailwind config
- Prefer updating `.glass-card`, `.btn-primary`, `.btn-secondary`, `.input-field` in `index.css` so consumers of utilities inherit both themes

## Changes

1. `frontend/index.html`
   - Change: Remove forced `class="dark"` from `<html>` (light default). Set body to theme-aware base: e.g. `bg-surface-50 text-surface-900 dark:bg-surface-950 dark:text-surface-100`.
   - Preserve: Viewport, title, font link (font may change under plan 03 — coordinate).
   - Verify: First paint is light; adding `dark` on `<html>` flips body.

2. `frontend/src/index.css`
   - Change: Add light `:root` CSS variable values (bg/text/border) and dark overrides under `html.dark`. Update `.glass-card`, `.btn-secondary`, `.input-field`, `.nav-link*` for light borders/backgrounds and `dark:` counterparts.
   - Preserve: Utility class names.
   - Verify: Components using utilities look correct in both themes.

3. `frontend/src/components/AppLayout.tsx`
   - Change: Replace `bg-surface-950 text-white` shell with light/dark-aware classes; sidebar/header borders use `border-surface-200 dark:border-surface-800`. Add a compact theme toggle next to `NotificationBell` that toggles `document.documentElement.classList` and persists to `localStorage` key `physiqo-theme`.
   - Preserve: Nav structure (coordinate with plan 01 if both applied).
   - Verify: Toggle survives refresh; shell readable in both modes.

4. Primary pages (minimum set)
   - `frontend/src/features/auth/LoginPage.tsx`
   - `frontend/src/features/auth/RegisterPage.tsx`
   - `frontend/src/features/dashboard/DashboardPage.tsx`
   - `frontend/src/features/dashboard/components/AIInsights.tsx`
   - Change: Replace `text-white` → `text-surface-900 dark:text-surface-100` (or `text-surface-900 dark:text-white`); panels `bg-white dark:bg-surface-900 border-surface-200 dark:border-surface-800`; muted text `text-surface-500 dark:text-surface-400` instead of raw `text-gray-*` where practical.
   - Preserve: Form behavior, data fetching, layout structure.
   - Verify: Login + Dashboard readable in light and dark without washed-out or invisible text.

5. Follow-on sweep (same PR if timebox allows, else follow-up)
   - Same class pattern on Nutrition, Workouts, Body Comp, Products entry pages.
   - Exclude: Deep modal internals can inherit if parents set text color; fix any remaining `text-white` that breaks light mode when found during validation.

## Scope

- Inherit: Any child using relative `currentColor` / inherited text
- Verify: Auth + Dashboard + AppLayout mandatory; other feature pages best-effort in same change set
- Exclude: Redesigning information architecture; new component library package

## Validation

- Product: User can use app in light mode; can switch to dark and back; preference persists
- Interface: `/login`, `/`, shell header toggle; date inputs on forms; 375px and desktop
- System: No parallel theme store fighting `class="dark"`; single source = `html` class + localStorage
- Repository: `cd frontend && npm run build` → succeeds

## Stop conditions

- Stop if brand palette rewrite (plan 03) lands first without coordinating token names — rebase class updates onto new tokens.
- Stop if forced dark is a temporary product requirement for a release branch — clarify with owner.

## Design documentation

- After acceptance: Document “Default theme: light; `html.dark` opt-in; persistence key `physiqo-theme`” in `frontend/DESIGN.md`.
