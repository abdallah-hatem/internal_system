# S&F Apex — Design Direction (v2)

> Source: `SF-Apex` (Race timing). Token values live once in `apps/web/src/app/globals.css` (Light + Dark). Components use semantic Tailwind tokens (`bg-background`, `bg-card`, `text-foreground`, `text-muted-foreground`, `bg-primary`, `text-success`, `text-destructive`, `border-border`) — never raw hex codes.

## Feel
**Race-timing precision.** High-contrast, fast-scanning financial cockpit for an Egyptian motorcycle-parts importing house:
- Always-dark obsidian sidebar anchoring navigation, paired with crisp light canvas or deep graphite dark mode.
- Tight, intentional geometry: 4px grid, rounded panels, sharper controls, 1px hairline borders, zero soft-blur clutter.
- Numbers come first: tabular lining figures everywhere money or quantities appear, so every column aligns digit for digit.

## Colour Roles
- **Canvas & Surface:** Neutral cool-grey canvas in light mode with pure-white elevated panels; in dark mode the store's own charcoal canvas, panels and hairlines, so both apps are equally dark (owner 2026-12-22; `dark-matches-store.test.ts`), with the store's softer red for words.
- **Primary (Racing Red):** Active navigation highlight, primary actions ("New invoice", "New cycle"), active route progress markers, and brand racing stripes.
- **Accent (Cobalt Blue):** Focus rings, in-transit state badges, secondary sparklines, and interactive links.
- **Profit & Loss:** Deep emerald green for profit/gains/in-customs; crimson rose for losses/overdue/destructive actions — WCAG AA compliant in both Light and Dark.
- **Sidebar:** Permanently dark race-cockpit chrome in both themes so the brand mark and active section stay unmistakable.

## Typography
- **Display headings (EN):** Barlow Condensed Bold/ExtraBold, uppercase on `h1`/`h2`, tight tracking.
- **UI & Tabular Numbers (EN):** Figtree (500–800) with `tabular-nums lining-nums`.
- **Text waits for its own font** (`display: 'block'` in `lib/fonts.ts`), never a stand-in that is then swapped (owner 2026-12-24).
- **Arabic (RTL):** Cairo (500–900), normal case, generous line-height, never skewed or tightly tracked.
- **Brand wordmark:** Archivo skewed italic with three racing-red vertical stripes.

## Icons
- **Phosphor Duotone** (`@phosphor-icons/react`, `weight="duotone"`) wrapped in `apps/web/src/components/ui/icons.tsx` — one single icon module across the entire Office Dashboard. Never mix stock outline sets.

## Motion & Responsiveness
- Subtle 160ms transitions for hover/active/theme states; respect `prefers-reduced-motion`.
- Full RTL mirroring for Arabic (`dir="rtl"`), including sidebar position, route progress tracks, and directional icons.
- Desktop (`≥ 1160px`): persistent 228px dark sidebar + 69px header. Tablet (`768–1159px`): compact top bar with drawer trigger, brand mark, language toggle, and theme toggle. Phone (`< 768px`): the phone layout below.

## Phone layout (owner, 2026-12-22: "the dashboard cluster, with the app bar from A")

- **Dark above, sheet below.** The header, a page's title and its headline figures are dark in both themes. Everything else is a sheet with 24px shoulders that slides up over them. Wrap the two parts of a page in [PhoneCluster and PhoneSheet](../apps/web/src/components/layout/phone-cluster.tsx); a page with neither is all sheet. The look is one block in `globals.css` ("Phone layout"); do not restyle it per page.
- **Headline figures swipe** sideways in one row (`phone-swipe`), about three quarters of the width each, so the next one shows.
- **The dock** floats at the foot: five places, the open one red with its short name (icon only below 360px), and the red add button beside it. The red moves at once, never faded. Anything pinned to the foot of a page sits above it: `5.25rem + --phone-bar-inset`.
- **Add** opens a sheet with what the reader's role may create. Each line lands on the list that owns the form, with `?new=1`.
- **Popups are a floating deck** (owner 2026-12-23): the page steps back and the card rides up with a gap all round, red stripes before its title. Drag its header down, tap the X or tap outside to close. One main button has the width; mark a hand-written Cancel `data-dialog-cancel` and it is not shown on a phone. All of it is in `components/ui/dialog.tsx` and "Floating deck" in `globals.css`; a new popup gets it by using `Dialog`.
- **The menu** opens from the header as a grid of every page, with language, theme and Log out, which the phone header does not hold.
- **The header names the page** once its title has scrolled away. Give an `h1` a `data-short-title` when its text is too long for that.
- **The strip behind the clock and notch** is the header's dark in both themes (owner 2026-12-24). An iPhone takes that colour from `body`, not from the header or `theme-color`, so on a phone `body` is `--phone-night`; never give it a light background there.
- **Nothing behind the frame scrolls.** `html` and `body` are held at the frame's height. A `100vh` body behind a `100dvh` frame let iOS push the header off the screen.
- Named colours for the dark: `night-*`.

## Controls and lists (owner, 2026-12-22)

- **Nothing native.** No browser checkbox, radio, select, date picker, `alert`, `confirm` or `prompt`. Use the shared
  Checkbox, `Select`, `DatePicker` and our own dialogs.
- **An empty list** is a rev counter at rest ([IdleGauge](../apps/web/src/components/ui/idle-gauge.tsx), through
  `EmptyState` and `NoMatch`): the needle sweeps once and settles on zero, then a short title, a line of help and one
  button. No box around it. Red button when it starts something; outlined when it only clears a search or filter. The
  dial is never mirrored. Small slots inside a card or a picker keep the plain icon (`size="compact"`).
- **Dates are one menu** ([DateRangeFilter](../apps/web/src/components/ui/date-range-filter.tsx)): Any date, Today,
  Yesterday, This week (from Saturday), This month, Last month, Choose dates. The two day fields show only with Choose
  dates. Analytics has its own period menu and uses the fields alone (`fieldsOnly`).
- **Clear all** undoes everything that narrows or reorders the list, sort included. On a phone it is as wide as its
  words, never the full row.
- **Language** is one pill, EN | عربي, the one in use red ([LanguageToggle](../apps/web/src/components/layout/language-toggle.tsx)):
  in the header, the phone menu and the login, the same as the shop's. English stays on the left in both languages, and
  the page keeps its filters.
- **The toast is "Race stripes":** a dark plate with stripes in its tone, driving in from the inline end.

- **Money and goods pages** (owner 2026-12-27, picked from mockups): the headline figures in one strip
  ([FigureStrip](../apps/web/src/components/ui/figure-strip.tsx)), one bar showing how they divide, then a card per
  person or thing; long explanations sit under a small "how" line. Used by the profit window, one ledger entry, where
  the goods are, a cycle's Money tab, one customer, one settlement and a cycle's Shipment tab (a card per leg, and a
  card per handover from the UAE to Egypt; Purchases & stock keeps its look, owner 2026-12-27).
- **Settings and Website CMS** are sections: a list at the side on a computer, a dropdown on a phone. A section with
  unsaved or refused fields is marked in the list.

## Which layout each page has

The owner picked these from mockups, since deleted. This list is the record.

| Page | Layout |
|---|---|
| Login | One step at a time: email, then password |
| Dashboard | Briefing: three headline figures, Needs attention, the rest as rows |
| Analytics | Chart first, figures beside it, both lists as ranked bars; today's Sales cash card kept |
| Store stats | Five figures, then the steps from visit to order as bars that show who was lost at each, then who left; every list is ranked bars, five rows and "Show all" (2026-12-27, not from a mockup) |
| Notifications | Inbox: filters by kind with counts, grouped by day |
| Cycle page | Big figures and the stage track, then tabs |
| New cycle | All steps on one page with a running total; a step's name scrolls to it |
| Inventory | Batches by cycle with value and age |
| Sales, Customers | Cards; a customer's page is a tabbed account |
| Payments | Day book: a total per day, the chosen payment in a side pane (a dialog below 1280px). Contracts are progress cards |
| Ledger | Statement with cash movement and the selected entry's details |
| Partners, Settlements | All cards and individual profiles, settlement waterfall |
| Settings | Side menu, rate cards with their last move, audit log as sentences by day, filters in dropdowns |
| New order | One fast sheet, driven from the keyboard |
| Record payment | Shows which orders the money goes to |
| Order details | Total, paid and still owed on top; items beside what happened; one main button, the rest under More |
| Customer form | The customer's card builds beside the form |
| Ledger entry | Amount first, then tap a category |
| Suppliers, Shipping providers | Cards: the total bought or shipped, Call and WhatsApp or WeChat one tap away, a switch between the two (owner 2026-12-24) |
| Lenders | Cards: still owed, overdue and next due on top, one card per lender with how much is repaid (owner 2026-12-24) |
| One lender | Three figures, then each loan with its repayments, the plan beside it (owner 2026-12-24) |
| New purchase order | The order slip builds beside the form (owner 2026-12-24) |
| New shipping leg | Tap the answers: which way, who carries it, how it is charged, has it left (owner 2026-12-24) |
| Search, filters and sorting, on every list | Search, one Filters button with a count, one Sort button. The filters open together in one box with "Show N": a column for each question, long lists (every customer, every category) open in their own column with a search box from nine rows up; on a phone, the floating sheet with the questions one under the other. No chips on the page and no row of dropdowns (owner 2026-12-24, option B). All of it is in the address, through [useServerList](../apps/web/src/lib/server-list.ts) or [useListAddress](../apps/web/src/lib/list-address.ts), never in `useState`; `unit/filters-in-address.test.mjs` refuses one (owner 2026-12-31) |
| Dropdowns, on every form and filter | **Open:** white (the card colour in dark), the field's name on top beside the stripes with how many there are, rows with a picture, initials or icon, a second line and a figure at the end; the chosen row is filled with the main red (owner 2026-12-24: "B for all, but white not black"). On a phone the list is a floating sheet. **Closed, in every state:** a mark at the start (what kind of thing goes there, then the chosen one's own), the name, its figure at the end ("owes 2,200", "Today"), the arrow (option C). Dates: the same field, with the usual days beside the calendar, never one the field would refuse. Parts: `components/ui/picker.tsx`; every `Select` states its `kind` |
| Buttons | Normal ones: rounded, plain words, one size and one red for every main button (`.main-button`). He picked "Racing" (slanted capitals, leaning ends) from a mockup and turned it down the same day: "I need normal one" (owner 2026-12-24). Quiet and small buttons (Cancel, Call, Edit) are outlined or plain |
| Every other pop-up | The parts in `components/ui/form-parts.tsx`: − and + beside each product, one large amount, a tinted panel with what saving does, the running total in the footer (owner 2026-12-24) |

## Pagination

- Use Previous, numbered pages and Next. Mirror the arrows in Arabic. Disable unavailable directions and mark the current page with `aria-current="page"`. Selecting the current page leaves the view in place.
- The office draws them as one joined strip (owner 2026-12-27, "go A"): 46 px squares on the card colour, the current page solid red. On a phone the strip fills the width and holds five numbers at most; the pages beside the current one give way to dots.
- On a page change, show the list’s own card or table skeleton immediately. Start the server request and scroll together. Preserve the scroll range so a short last page cannot pull the viewport down again. Reveal the requested rows once the response and scroll are complete.
- Scroll the storefront window or the office main panel to the top. Embedded lists such as remainder expenses scroll to their section heading. Respect reduced motion by scrolling instantly.
- Keep the toolbar and filters available. Preserve search and sort parameters when paging. Search, filter changes and background refreshes must not trigger the pagination scroll.
- Office lists use [Pagination](../apps/web/src/components/ui/pagination.tsx) with [useServerList](../apps/web/src/lib/server-list.ts). The catalogue uses [PagedResults and PageLink](../apps/site/src/components/shop/page-link.tsx). Check both directions with a short last page and a slow response.

## What to Avoid
- Generic blue-on-white SaaS defaults or purple/indigo gradients.
- Transparent form inputs or unstyled native selects/checkboxes.
- Skewing or uppercasing Arabic headings.
- Stock thin outline icons (`lucide` / raw `heroicons`).

## Icon Weight Rule (Owner Preference)
- Use Phosphor `weight="duotone"` for rich entity/navigation icons, **never** on `Plus` (`+`), `X` (`×`), `Check` (`✓`), or `Power`/`PowerOff` — Phosphor Duotone adds a faint shaded box behind `+` and `×`. Always render those geometric utility icons with crisp `weight="bold"`.

## Stat Cards — "Big Number" (owner 2026-12-17, option F; replaced option C "Pit board" the same day)
- Every stat card (dashboard tiles, Analytics' Sales cash, the tab summary strips, the product page's stats) is a plain card (`bg-card`, 1px hairline, radius 10) with a **3px top rule in the card's tone**. One definition: `apps/web/src/components/ui/stat-head.tsx` (`StatHead`, `StatHeadSkeleton`, `statFrame`, `STAT_CURRENCY`).
- Top line: the label in Barlow Condensed uppercase, tracked, muted (EN) or Cairo in normal case (AR, never uppercased or tracked); a count badge beside it where there is one. In the top end corner (top right in EN, top left in AR, logical `end-*`) a round icon, 38px (36px on a phone), the Phosphor Duotone icon at 22px in the tone's colour on a 12% tint of it (owner: "make the icons a bit bigger"). The label line stops short of the icon and is cut with an ellipsis, never run under it.
- Then the figure, big in Barlow Condensed 800 (line-height 1, auto-fitted to one line), with the currency small and muted beside it in Figtree ("222,225.00" + "EGP") through `Money`'s `currencyClassName`: still one LTR run, Latin digits, read out as one figure. Then the worded profit pill with its (i) on its own line, then the last line.
- Tones — what the figure means, never a raw colour: money in / profit **emerald**, owed to us **cobalt**, we owe / expenses / loss **rose**, stock **violet**, warnings **amber**, cycles **racing red**. Net profit is emerald at zero or above, rose below. Tokens: `--apex-chip-*` (the rule, same in both themes) and the canvas tones `success`/`info`/`destructive`/`stock`/`warning`/`primary` (the icon) in `globals.css`.

## A Batch's Movements — "Ledger with Running Balance" (owner 2026-12-17, option B)
- What opens inside a batch (Product Details' batch strips, the Inventory tab's batch row) is one table, defined once: `apps/web/src/components/inventory/batch-movements.tsx` (`BatchMovementList`).
- An **obsidian header row** in the display face (Cairo, normal case, in Arabic): Movement · Qty · Left after · Who · Unit price · Record · Date. It is the sidebar's `--apex-sidebar` in light and the canvas in dark, a shade below the graphite card.
- **Movement:** a 24px solid icon chip in the movement's colour, then its short name in bold: out / sold **rose**, in (received, returned, moved in, samples back) **emerald**, samples out **violet**, damaged / written off / adjusted **amber**, reserved / released **cobalt** (`--apex-chip-*`).
- **Qty** is signed (+ emerald, − rose). **Left after** is the batch's units after that movement, summed client-side from the oldest movement to the newest, in a small tinted box; a figure below zero is shown in rose, never hidden. Newest first.
- **Who:** the customer or "Walk-in", then "· branch" muted; "—" when nobody. **Record:** the number as a red monospace link when it opens something, else the record's kind in muted words; never cut.
- Nothing wraps: every cell is one line and the table scrolls sideways inside its own frame on a narrow screen.
- A **Check** footer row: total in / total out, the final Left after, and "Matches the batch: N left ✓" — or, when the movements and the batch's remaining quantity disagree, a rose warning "Movements give X, the batch says Y" (stored data the business could not have produced; CLAUDE.md §7). On a phone, where the footer scrolls off to the side, the verdict is repeated under the table.

## Public shop (`apps/site`): "Night ride" — owner 2026-12-17

Picked by the owner from four directions (A Pit lane, B Clean catalogue, C Rider culture, D Night ride): "go with the
night ride design I love it". The mockup is deleted; the shop itself (`apps/site`) is the reference.

- **Idea:** the shop is a motorcycle's TFT dashboard at night. The featured product sits in a rev-counter ring, with its
  price in the speed readout's place; a red road grid and speed streaks give depth; best sellers are plain product cards (their P1…P6 numbers
  went, owner 2026-12-27); the reasons to buy are the finish flag, and the footer is the logo on that road; a product's specs are gauges; checkout steps are a trip meter.
- **Brand kept from the office:** S&F wordmark, racing red `#F62E39`, Barlow Condensed italic for display, Cairo for
  Arabic. Chakra Petch is added for readouts and gauge numbers only.
- **The rule that keeps it usable:** spectacle stays in the hero, transitions and details. Product cards, prices,
  buttons and forms are plain and high-contrast: prices on one line, buttons 44–60 px, fields 54 px with labels, stock
  always in words (never a count), a big search under the hero on a phone.
- **Category cards (owner 2026-12-25, "Big product" of three):** flat panels, `--red-fill` and `--steel` in turn, no border
  or gradient. The product comes out of the top, the name is upright Barlow Condensed (Cairo in Arabic) under it, never
  over it. Section headings are straight, in the text font. On a phone they swipe in one row, like the banners.
- **Why buy from us (owner 2026-12-25, "Cards C", finish flag, of three; it replaced the warning lamps):** four tiles of one
  size that touch, `--red-fill` and `--steel`, two by two on a phone and in one row on a computer. One big word or two, one
  short line, one icon; the headset comes out of the top of the first. Only "Ask us" is a link, and the whole tile is it.
  A tile with nothing true to say is left out and the others share the room (`reasons.tsx`, `reasons.css`).
- **Footer (owner 2026-12-25, "footer A", logo on the road, of three):** the whole logo, big, on the hero's red road grid,
  which stands still; under it who we are, WhatsApp and phone as two buttons, the email and the social pages, six links
  and the ways to pay. What the office leaves empty takes no room. The logo is one SVG with the letters as outlines
  (`components/ui/logo.tsx`): no font file, and the letters take the text colour of the theme. WhatsApp's own green under
  dark words is `--wa-fill` with `--on-wa`.
- **Dropdowns in the store (owner 2026-12-25):** no focus ring, open or closed: the arrow turns, and only by keyboard the
  edge gets brighter. Pressing an open one closes it, by finger too. The open list never sticks out past the page's edge.
- **The InstaPay pay page is calm:** glow on the amount only; copy buttons, hold timer, upload, "what happens next",
  "we never ask for a card number, password or OTP".
- **Motion:** the rev sweep plays once on load; parallax by layer; all of it off under `prefers-reduced-motion`, where
  everything shows its final state.
- **Both themes, with a switch (owner 2026-12-17: "both with a switch").** It opens dark, whatever the
  system is set to, until the buyer picks white (owner 2026-12-23); the choice is remembered. Light is the same dashboard in day mode — white dial,
  ink segments, red redline and glow, red road grid on white. Stock
  colours are darkened in light mode for contrast (green `#087A4B`, amber `#A35E00`).
- **Arabic is Modern Standard Arabic (owner 2026-12-18),** short and warm, never Egyptian colloquial: الدراجات النارية
  not موتوسيكل, نتصل بك not هنكلّمك. A label that grows in MSA is shortened rather than left to wrap a button
  («أضف للسلة»). Guarded by `apps/site/src/lib/msa-words.test.ts`.
- **Fonts (2026-12-24).** A page fetches only the font files it draws with: 3 to 8, not all 13. The faces are in
  `styles/fonts.css`, what a page asks for ahead is in `lib/fonts.ts`. The wordmark and the language switch have files of
  those letters alone, so changing "S&F", "EN" or "عربي" means making the file again. `tests/fonts.spec.ts` fails on a font
  fetched and not drawn, or drawn from a wrong address.
- **Navigation.** At 900 px and above, show Shop, Delivery & Returns, Track Order and Contact Us. The contact link uses the shop’s WhatsApp number and disappears when no number is configured. Keep categories in the catalogue. Below 900 px, retain the five bottom tabs, but not in the checkout, which has its own line at the top (owner 2026-12-24).
- **Language switch.** Keep EN and عربي in a fixed order, highlight the current language and retain the page and query parameters when switching.
- **Product photos.** The office and store use the same saved product photos. Show the localized “No photo” state for missing images. The homepage hero artwork is separate.
- **Before launch**, check the hero callouts, account name, featured badges and payment QR against the shop settings.
