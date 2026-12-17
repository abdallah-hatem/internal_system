# S&F Apex — Design Direction (v2)

> Source: `SF-Apex` (Race timing). Token values live once in `apps/web/src/app/globals.css` (Light + Dark). Components use semantic Tailwind tokens (`bg-background`, `bg-card`, `text-foreground`, `text-muted-foreground`, `bg-primary`, `text-success`, `text-destructive`, `border-border`) — never raw hex codes.

## Feel
**Race-timing precision.** High-contrast, fast-scanning financial cockpit for an Egyptian motorcycle-parts importing house:
- Always-dark obsidian sidebar anchoring navigation, paired with crisp light canvas or deep graphite dark mode.
- Tight, intentional geometry: 4px grid, rounded panels, sharper controls, 1px hairline borders, zero soft-blur clutter.
- Numbers come first: tabular lining figures everywhere money or quantities appear, so every column aligns digit for digit.

## Colour Roles
- **Canvas & Surface:** Neutral cool-grey canvas in light mode with pure-white elevated panels; deep charcoal canvas in dark mode with graphite panels and clear hairline borders.
- **Primary (Racing Red):** Active navigation highlight, primary actions ("New invoice", "New cycle"), active route progress markers, and brand racing stripes.
- **Accent (Cobalt Blue):** Focus rings, in-transit state badges, secondary sparklines, and interactive links.
- **Profit & Loss:** Deep emerald green for profit/gains/in-customs; crimson rose for losses/overdue/destructive actions — WCAG AA compliant in both Light and Dark.
- **Sidebar:** Permanently dark race-cockpit chrome in both themes so the brand mark and active section stay unmistakable.

## Typography
- **Display headings (EN):** Barlow Condensed Bold/ExtraBold, uppercase on `h1`/`h2`, tight tracking.
- **UI & Tabular Numbers (EN):** Figtree (500–800) with `tabular-nums lining-nums`.
- **Arabic (RTL):** Cairo (500–900), normal case, generous line-height, never skewed or tightly tracked.
- **Brand wordmark:** Archivo skewed italic with three racing-red vertical stripes.

## Icons
- **Phosphor Duotone** (`@phosphor-icons/react`, `weight="duotone"`) wrapped in `apps/web/src/components/ui/icons.tsx` — one single icon module across the entire Office Dashboard. Never mix stock outline sets.

## Motion & Responsiveness
- Subtle 160ms transitions for hover/active/theme states; respect `prefers-reduced-motion`.
- Full RTL mirroring for Arabic (`dir="rtl"`), including sidebar position, route progress tracks, and directional icons.
- Desktop (`≥ 1160px`): persistent 228px dark sidebar + 69px header. Tablet/Mobile (`< 1160px`): compact top bar with drawer trigger, brand mark, language toggle, and theme toggle; 2×2 KPI grid on phones (`390px`).

## What to Avoid
- Generic blue-on-white SaaS defaults or purple/indigo gradients.
- Transparent form inputs or unstyled native selects/checkboxes.
- Skewing or uppercasing Arabic headings.
- Stock thin outline icons (`lucide` / raw `heroicons`).

## Icon Weight Rule (Owner Preference)
- Use Phosphor `weight="duotone"` for rich entity/navigation icons, **never** on `Plus` (`+`), `X` (`×`), `Check` (`✓`), or `Power`/`PowerOff` — Phosphor Duotone adds a faint shaded box behind `+` and `×`. Always render those geometric utility icons with crisp `weight="bold"`.
