# Office mockups — every page and tab, three options each (owner 2026-12-18)

The owner: "make mockups for all tabs and page in the admin panel so i can later choose what i want".

## What each mockup is
- **One page or tab = one HTML file** in `docs/design/office/<group>/<slug>.html`, e.g. `catalogue/products.html`.
- **Three options on that page: A, B and C**, switched from a fixed control bar at the top.
  - **A — as built:** the page as v2 shows it today, redrawn faithfully, so it can be compared. Read the real page:
    `apps/web/src/app/[locale]/<route>/page.tsx` and its components.
  - **B and C — two clearly different layouts** of the same content and actions: different information design, density
    or structure. Examples: table vs cards vs board; master–detail split vs drawer; summary-first vs list-first; tabs vs
    one long page with anchors; a timeline instead of a table. Not two recolours of A. Each must still do everything A
    does, with the same data and actions.
  - Under the option title, write one line saying what B or C changes and why someone might prefer it.
- **All three use the S&F Apex design system**: `docs/DESIGN.md` and the token values in
  `apps/web/src/app/globals.css` (light and dark), copied inline. Because every option uses the same system, the
  owner can pick per page and the app stays consistent. Apex features to include:
  - the dark obsidian sidebar with the real menu groups (`apps/web/src/components/layout/nav-model.ts`)
  - the 69px header
  - Barlow Condensed / Figtree / Cairo type
  - Phosphor duotone icons, drawn as inline SVG, but never duotone on + × ✓
  - "Big Number" stat cards
  - tabular figures
  - the tone meanings: emerald profit/in, cobalt owed to us, rose loss/we owe, violet stock, amber warning, racing-red cycles
- **Control bar** (fixed, top, small, outside the mock's chrome), identical in every file:
  - `A · B · C` option buttons
  - `Light / Dark`
  - `EN / AR`
  - `Desktop 1440 / Phone 390`: the mock renders inside a frame of that width
  - the page name on the left
- **EN and AR:** the AR view is real Arabic, Modern Standard (not Egyptian colloquial), with `dir="rtl"`, the
  sidebar on the right, mirrored icons, Cairo font, and Arabic headings never uppercased.
- **Data:** invented but realistic for this business, a motorcycle-parts importer in Egypt. Includes:
  - cycles CYC-2026-0007
  - EGP and CNY/AED amounts with real-looking figures
  - Arabic and English customer and shop names
  - long names, a big 8-digit figure, a loss, and an empty state somewhere

  Never copy names or figures from any database.
- **Self-contained, so the desktop app can preview it** (it opens files in an `about:srcdoc` sandbox):
  - one file
  - all CSS and JS inline
  - fonts from Google Fonts `<link>` is OK; fall back to system fonts if offline
  - no relative files, no images except inline SVG or data URIs
  - no `history.pushState` / `replaceState` / `location` writes, no localStorage
- **Interactive enough to judge:** tabs switch, drawers and dialogs open (one main dialog per page), and rows expand
  where the real page expands them. Not a full app.
- **Check each file:** load it inside `<iframe srcdoc>` with Playwright, catch `pageerror`, and screenshot each of
  A/B/C × light/dark × EN/AR at 1440 and B at 390. Then LOOK at the screenshots, and fix overflow, overlap and broken
  RTL.
- Do not edit app code. Do not commit; the main thread commits. Write only inside your group's folder.
