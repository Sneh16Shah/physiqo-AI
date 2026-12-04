# Reduce generic “AI dashboard” presentation on primary surfaces

Written against: a371198

## Evidence chain

- Surface: Auth entry (`LoginPage` / `RegisterPage`), live shell (`AppLayout`), home dashboard (`DashboardPage` + `AIInsights`)
- Problem: Within the dashboard, sibling panels use flat `bg-surface-900 border border-surface-800` cards while `AIInsights` uses an indigo→brand gradient panel (`from-indigo-900 to-brand-900 border-indigo-500`). Dashboard metrics use emoji badges while `AIInsights` uses SVG. Shell and auth hardcode indigo `brand-*` + Inter, matching a generic SaaS/AI template look. User requested a UI that does not look AI-generated, plus light mode (plan 02).
- Design evidence: Direct contradiction — `DashboardPage` stat/activity cards vs `AIInsights` gradient treatment on the same route `/`. Icon language split: emoji in dashboard cards vs SVG in `AIInsights`. Governing tokens: `brand` indigo scale + `fontFamily.sans: Inter` in `frontend/tailwind.config.ts` and `frontend/index.html`.
- Owner: `AIInsights.tsx` for panel contradiction; `tailwind.config.ts` + `index.html` for type/color identity; `DashboardPage.tsx` / `AppLayout.tsx` for icon and chrome presentation
- Scope and affected surfaces: Theme tokens (global), login/register, AppLayout brand mark, Dashboard + AIInsights
- Uncertainty: Exact replacement brand hue — user asked to avoid purple/indigo AI cliché; choose one decisive athletic direction (deep teal + charcoal) rather than offering alternatives mid-implementation

## Design decision

1. Restyle `AIInsights` to the same elevated panel language as dashboard siblings (no indigo gradient wash).
2. Replace emoji metric markers on the dashboard with simple inline SVGs consistent with `AIInsights`.
3. Shift brand tokens from indigo to a **teal** scale (fitness/health, not purple-AI) and swap Inter for **DM Sans** (UI) — keep one family to avoid a loud display/serif stack that fights a dense app.
4. Soften auth and shell: light atmosphere via subtle warm-neutral page wash (not flat pure gray, not purple glow); brand wordmark without gradient-orb logo.

Coordinate with plan 02 so new tokens include light and `dark:` pairs.

## Reuse

- Dashboard panel exemplar: stat cards in `DashboardPage.tsx` (`bg-surface-900 … border-surface-800` → theme-aware after plan 02)
- SVG style exemplar: bolt icon treatment in `AIInsights.tsx` (stroke icons, no emoji)
- Utility buttons: prefer `.btn-primary` / `.btn-secondary` / `.input-field` from `index.css` on Login after token update

If new primitives are required: none beyond token + font updates; do not add a `components/ui` package in this change.

## Changes

1. `frontend/tailwind.config.ts`
   - Change: Replace `brand` indigo hex scale with teal (example anchors: 500 `#0d9488`, 600 `#0f766e`, 700 `#115e59`, with matching 50–950). Keep `surface` neutrals; optionally nudge surface midtones slightly warmer (avoid cream `#F4F1EA` cliché — use cool stone/slate neutrals).
   - Preserve: Token name `brand` so class names across the app keep working.
   - Verify: `bg-brand-600` etc. resolve to teal.

2. `frontend/index.html`
   - Change: Load `DM Sans` (weights 400–700) instead of Inter; update `fontFamily.sans` in Tailwind to match.
   - Preserve: preconnect pattern.
   - Verify: Computed font on body is DM Sans.

3. `frontend/src/features/dashboard/components/AIInsights.tsx`
   - Change: Remove `bg-gradient-to-r from-indigo-900 to-brand-900` and `border-indigo-500`. Use same panel classes as dashboard cards; keep lightning SVG; use `text-brand-600` / `dark:text-brand-400` for accents instead of indigo utilities.
   - Preserve: Fetch/dismiss behavior and empty/loading states.
   - Verify: Insights panel visually matches sibling cards on `/`.

4. `frontend/src/features/dashboard/DashboardPage.tsx`
   - Change: Swap emoji badges for small SVGs; drop emoji from section headings; keep structure. Align primary CTA with `.btn-primary` if practical.
   - Preserve: Data loading and links.
   - Verify: No emoji in dashboard chrome; hierarchy unchanged.

5. `frontend/src/components/AppLayout.tsx` + auth pages
   - Change: Wordmark `PhysiqO` with teal accent on “O” (text only, no gradient square). Login/Register: light page background with subtle radial or linear wash using surface/brand at low opacity; form panel elevated white/dark surface; use `.input-field` and `.btn-primary`.
   - Preserve: Auth API flow.
   - Verify: First viewport of login shows brand as strong text signal, light atmosphere, no purple gradient card.

6. `frontend/src/index.css`
   - Change: Update `--color-brand` RGB to teal; adjust `.btn-primary` shadow to brand teal (not purple glow).
   - Preserve: Utility names.

## Scope

- Inherit: Every `brand-*` consumer app-wide (color shifts automatically)
- Verify: Login, Register, Dashboard, AppLayout nav active state
- Exclude: Full icon system / illustration pack; marketing landing page; rewriting all feature tabs’ copy

## Validation

- Product: Primary task (login → dashboard) reads as a fitness product in light mode, not a purple AI template
- Interface: `/login`, `/register`, `/`; compare AI Insights panel to adjacent cards; check brand buttons
- System: Single `brand` token owner; no second accent palette introduced
- Repository: `cd frontend && npm run build` → succeeds

## Stop conditions

- Stop if stakeholders require keeping indigo for existing brand guidelines — record exception and only do AIInsights + emoji cleanup.
- Stop if plan 02 and 03 conflict on body background — apply token/font first, then theme-aware classes.

## Design documentation

- After acceptance: Record brand teal scale anchors, DM Sans, “no gradient promo panels on dashboard,” and “SVG over emoji in primary chrome” in `frontend/DESIGN.md`.
