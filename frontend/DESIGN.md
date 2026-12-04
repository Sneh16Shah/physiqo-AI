# PhysiqO frontend design

## Shell
- Persistent sidebar from `md` up; off-canvas drawer below `md` (`AppLayout`).
- Brand wordmark: text only — Physiq**O** with teal accent on “O”.

## Theme
- Default: light.
- Opt-in dark via `html.dark`; preference key `physiqo-theme` (`light` | `dark`).
- Toggle lives in the app header.

## Tokens
- Brand: teal scale (`brand-500` `#14b8a6`, `brand-600` `#0d9488`).
- Surfaces: cool stone neutrals (`surface-50` … `surface-950`).
- Type: DM Sans.

## Patterns
- Elevated panels: `.panel` / white + `border-surface-200` (light), `surface-900` + `border-surface-800` (dark).
- No indigo gradient promo panels on the dashboard.
- Prefer stroke SVG over emoji in primary chrome.
- Reuse `.btn-primary`, `.btn-secondary`, `.input-field`, `.nav-link`, `.nav-link-active`.
