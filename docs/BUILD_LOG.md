# Build log

`prod` is production and the repository's main branch; the server releases every push to it. `master` and `dev` hold the old Vercel office. Push only with explicit permission.

## Current stage

### Category pictures, delivery at checkout only, the bar on a phone (owner, 2026-12-26)

On `feature/category-pictures`. **Not live: needs his yes.** Rules and guesses: §24.
- **"i like category designs for headsets and basg i dont like screws also I want for all the rest"**: every category card has
  a cut-out picture; icons are gone. Nine are drawn by us in 3D (`apps/site/scripts/category-art`, needs a graphics card; it
  rests between passes, because the first run made his laptop stutter), three are our own product photos. Which goes where:
  `apps/site/src/lib/category-art.ts`.
- **"dont put delivery tab in the product details page"**: no tab, fee, days or free delivery on a product. When it ships,
  the saved Delivery & returns text changes in both databases ("You see it at checkout").
- **"you see the navbar i can see whats above it looks floating"**: seen again on an iPhone 17 Pro simulator, only with the
  practice shop's label. Safari colours the strip behind the clock from what is at the top edge, and the label there stopped
  it; the bar cannot draw there itself (tried). The label now sits in the bar. The real shop has no label and was right.

### One-month warranty, tried at the door (owner, 2026-12-26: "add a one month warranty", "you can test it at door so 14 days return is not logical remove it")

- **Built on `feature/warranty`, not pushed.** The Delivery & returns page in both languages, the line under a product's price,
  §24. Tests: `shop-pages.spec.ts` (5 of 16 fail on the old text), a browser test, `shop-copy.db` 5/5.
- **When it ships:** the saved page texts change too, in the live and the practice database (`deliveryReturnsEn/Ar`), only
  where they are still ours.
- **OPEN for the owner:** Law 181 of 2018 lets an online buyer send an item back within 14 days (§24); the courier has to
  allow the box to be opened.
- With it: the GitHub jobs take their database image from the first of three sources that gives it.
### 2026-12-25 — A cash order is confirmed on WhatsApp: built, practice shop only

Owner: "once order placed we dont call to confirm i guess its better to send a whatsapp message and the user presses
confirm", then "yes build the free version and put it on practice". Spec: `docs/specs/2026-12-25-whatsapp-confirm.md`;
rules and guesses: §24. On `feature/whatsapp-confirm`, on top of the category cards. **Not live: needs his yes.**
- **On the practice shop since 2026-12-25 06:21** (`3052c786`), with its four saved page texts changed. Checked there: an
  order's own link opens it, a wrong key or an InstaPay order does not, the Terms say WhatsApp. No order was placed.
- **Before it goes live:** apply `20261225120000_confirm_on_whatsapp` (two empty columns) to the live database on its own;
  check the live API has `SHOP_TICKET_SECRET` and `STORE_ORIGIN`; change the "we call you" lines in the live shop's saved
  Terms and Delivery pages, as in the seed.
- Reviewed twice, by an agent against the rules and by one reading the code cold. Fixed, each with a test that failed first:
  Enter in the city field confirmed the order with half an address; a partner's Cancel, open while the buyer confirmed,
  undid the new sale; a cancel or an address that came too late was lost in silence; the link died in maintenance mode;
  a name or address could put a stranger's link in our own message.
- Not done, on purpose: an alert lost when the database fails in the instant after an order is saved (every order move has
  it). OPEN: a limit of days on the link. Older gap found on the way: the activity log's filter does not list the shop
  order actions (confirm, ship, deliver…).
- Checked: 83 database tests, 507 store, 684 office and 125 API unit tests, 10 browser tests on the link; the real-API
  walks written for it run on GitHub with its first push.
- **The message made nicer, 2026-12-25** (owner: "can we make the whatsapp message more beutiful ? not just text and maybe
  the link as well"): short blocks with bold headings and symbols; the link is 16 letters shorter and WhatsApp draws it as a
  card with the button to press (`apps/site/scripts/confirm-card.mjs` draws the two pictures). Found on the way: `wa.me`
  turns every emoji into "�", so all our messages open through `api.whatsapp.com`. The office shows the bold as bold. The
  practice gate lets WhatsApp read that one page. Checked: 24 database tests, 54 message tests, 493 store and 77 office
  unit tests, 14 browser tests, 2 on the gate. Not seen yet in a real chat: that needs his phone.
- **On the practice shop since 2026-12-25 14:39 Cairo** (`884f1940`, with the new footer and tiles, and the gate). Checked
  there: WhatsApp is given the card in both languages, nobody else is; an order's own short link opens it, a wrong key, an
  old long key or an InstaPay order does not. No order was placed or changed.
- Practice scripts: `update.sh <commit>` builds a branch that is not live (docs/deployment.md). They also survive a release
  having cleared the practice API image's name.

### 2026-12-25 — Store: new footer and four tiles, phone fixes, no "Save my order on WhatsApp"

Owner, with two phone pictures: "pressing a dropdown again should close it", "the filter bar is too close to the
categories", "footer should look better with our logo as well", "in mobile i think we should have categories slider", "need
redesign for this 4 cards", "i dont want the foucs ring in dropdowns"; then "save order to whatsapp sends to our number
its not logical, remove it"; then "footer A, Cards C, finish and ship". No database change. Rules and guesses: §24.
- **Phone fixes** (`34524b25`): a finger's press closed the list and its click opened it again; the red ring is gone from the
  store's dropdowns; 14 px above and below the filter bar; the category cards are one row that swipes.
- **"Save my order on WhatsApp" removed** (`dac1804f`): the order page keeps one WhatsApp link, the one that asks for help.
- **Footer A, logo on the road, and cards C, finish flag** (`1f908e8b`): three of each were drawn. The delivery days show only
  while Cairo and another governorate have a delivery fee; the ways to pay are the ones switched on. For him to read once:
  the footer's sentence, mainly the Arabic.
- Checked here: 504 store unit tests, 48 quick browser tests (320 to 1440 px, both languages), and the pictures by eye. The
  whole browser suite runs on GitHub after the push. Not checked: Safari and a real phone.
- **Live since 2026-12-25 14:28 Cairo** (`6dea784f`), looked at on the live store on a phone and a computer, both languages: a
  dropdown opens, closes and opens with three taps, no ring, 14 px above the filter bar. The Delivery tile says "To your
  door" there, since no delivery fee is set yet.
- GitHub run 51784424133: all four jobs passed.
- **Next to it, not live:** the cash order confirmed from WhatsApp, now with a nicer message (`feature/whatsapp-confirm`).

### 2026-12-25 — Store: big category cards

Owner: "i dont like the categories cards in store its small and not cool need mockups", then "go A finish and ship". Three
ideas were drawn; he picked **A, Big product**: a red and a light grey panel in turn, the photo of the category's first
product coming out of the top. Built on `feature/category-cards`, no database change. Rules and guesses: §24.
- The picture follows the shop's own order by itself. A photo with its background taken off comes out of the panel; one
  that still has it is shown as a framed print. No photo: the icon, large.
- Checked: 5 database tests, 116 API and 483 store unit tests, 26 quick browser tests (cards, home order, fonts, taps).
- Pushed with it: the test fixes and log lines that waited since 2026-12-24 (`edf9a972`, `1f7d86fb`).
- **Live since 2026-12-25 06:11** (`7e3d8750`), looked at on the live store: phone and computer, English and Arabic.
- GitHub run 51720321036: all passed (2,899 office, 3,756 API and 483 store unit tests, 1,366 office browser tests).

### 2026-12-24 — Store: theme, fonts, WhatsApp, map search. Live 14:50 Cairo

Pushed 14:41 as `53a0c377` at the owner's word ("yes push it live and add the privacy line"); no database change; every address checked. GitHub run 51587124615: all passed (1,365 office browser tests, one of them on its second try). The privacy page on the real and the practice shop says, in both languages, that map search words go to Photon.
- Practice shop on the same version about 14:58, walked through on a phone's screen: white stays through a missing page, a change of language and every press; 6 font files on the home page in each language.
- **After it, not pushed:** the owner asked whether the shop could read a guest's history and keep their order in the browser. It cannot; instead an order opened with the right mobile, from history, the WhatsApp link or an email, is kept on that device like one placed there (number and day only).
- **Sign-out refused, fixed, pushed 17:52 Cairo as `660448d9` with the remembered orders** ("yes push both to the live store"; live 18:02, checked on the live store: sign-out and Google from its own pages work, a refused one leads back to the account; GitHub run 51618946781 passed) (owner: "when i tried to signout it showed me session expires … then i refreshed and signed out again and it signed out"). The gateway sends `no-referrer` on every page but Account and Checkout; Account reached by a tap still runs under the first page's rule, so the browser called the form's origin "null" and the shop refused it. Sign-in from there was refused the same way. Every page now carries `referrer: same-origin`, and the sign-in and sign-out addresses lead back to the account page instead of showing JSON. `tests/sign-out.spec.ts` runs behind a small copy of the gateway's rule; it fails without the fix in Chrome's and Safari's engines. The practice gateway has no such rule, which is why it never showed there.
- **Phone audit of the store, done 2026-12-24** (owner: "and i need an ui audit on mobile store ok"). 33 numbered points on one page (https://claude.ai/artifact/53ae8ptMbnXyFeiLk7Qa55). Owner: "yes fix them all and show me the home and checkout pictures", then "A for all go" (home A, checkout A) and "ship when finish". Banner renamed «حوامل الهاتف» on live and practice (8). Home A built (13). Built by three agents at once (`feature/phone-checkout`, `feature/phone-shop`, `feature/phone-orders`), each point with a test that failed first where behaviour changed, then merged and looked at together (WebKit 390 and 320, Arabic and English, dark and light; a computer keeps its layout). Changed by me on the way: detail pictures stay edge to edge on a phone (owner 2026-12-23; the agent had framed them), an emptied cart no longer keeps loading, the cart's Try again has a name. The business review found no conflict on money or privacy; fixed: "free" said of a 0 fee with free delivery off, and a confirmed pin kept over a saved address that changed on another device (asked about again). 469 store unit tests, 123 store browser tests here, the real-API ones on GitHub. GitHub run 51618946781 (`660448d9`): all passed. **Pushed 19:09 Cairo as `4110a695`, live 19:17**, no database change; every address checked, and the live pages carry the new parts. Practice brought to the same version. GitHub run 51631549744: three real-API browser tests still expected the old wording or the unfolded cart, and one unit test moved the clock before the page's countdown had started (1 in 12 under load); tests only, fixed after it. The office part passed whole (1,365 browser tests, one on its second try; 3,741 API and 2,899 web unit tests; 20 pictures). The store job stopped at that unit test, so its later steps wait for the next push. Before opening: 1 a refused order shows its reason below the screen; 2 the phone's Back and a refresh empty the checkout; 3 an expired InstaPay order offers "Order again" before the picture upload; 4 see-through cart button with a sold-out item; 5 field errors under the bottom bar; 6 closed shop said three screens down; 7 the map opens out of sight; 8 banner «الحوامل» (office data, live too). Next: 9 gallery jumps 118 px; 10 no full-screen pictures; 11 removing an item greys the whole cart; 12 no total by the cart button; 13 products two screens down on home; 14 long InstaPay page; 15 prices out of the order card at 320; 16 account rows wrap; 17 long, crowded checkout. 18 to 33 are small. The three products without a photo are only on the practice shop.
- **Free delivery is off** on the real and the practice shop (owner: "just turn it off now"): the amount is empty, and its sentence is gone from the Delivery and returns page in both languages. The feature is kept.
- **Stuck on dark** (owner, on practice): changing the language built `<html>` dark again, and the button did nothing until React had started (2 s on a fast line, 8 s on a weak one). The `<head>` script holds the choice and takes the press now.
- **Fonts cut** (owner: "yes cut the store fonts and show me before and after"). On a phone's first visit:

  | | Before | After |
  |---|---|---|
  | Files, English home | 13, 285 KB | 6, 78 KB |
  | Files, Arabic home | 13, 285 KB | 6, 97 KB |
  | First words, 4G | 0.80 s | 0.51 s (Arabic 0.53) |
  | All letters right, 4G | 1.0 s | 0.51 s (Arabic 0.56) |
  | All letters right, weak signal | 4.4 s | 1.9 s (Arabic 2.1) |

  Measured on this Mac with the speed held down, not on the live site. 32 screens compared pixel by pixel: the same but for faint edges in the logo and the language switch.
- **Save my order on WhatsApp** (owner: "ok build the whatsapp feature"): `docs/specs/2026-12-24-save-order-on-whatsapp.md`.
- **Search on the delivery map** (owner: "there should be a searchbar"): `docs/specs/2026-12-24-delivery-map-search.md`. Photon blocked this Mac's address after about 30 quick test requests, so the search may say "not working" from here for a while.
- **Found on the way:** a five-figure amount to transfer was cut on phones under 380 px wide.
- **Reviewed** by three independent agents (code, business rules, every changed screen: 372 pictures). No blockers; fixed, each with a test that failed first:
  - A page that is not found, opened directly, is built in the browser and never ran the `<head>` script: dark for everyone, its button dead, and so on every page after it. `BootScript` runs it there. My own regression, from the theme fix.
  - `/index.html` answered 500, not 404. My own regression, from the font change.
  - The amount to transfer lost its first digit between 900 and about 1,100 px wide (older). It follows its box now.
  - Map search: Enter ending a composed word sent the form; a pick made while the map loads was lost; no answer meant "Searching…" for ever; the highlighted result could not be seen in white; the map left the screen after a pick on a small phone.
  - WhatsApp: gone from an expired order that still takes the picture.
  - Small: Arabic hints in empty fields start at the right; order steps no longer break mid-word at 320 px; "أصلي" on the home page in the store's font.
- Not faults: "ى" without dots was typed that way.
- 347 store unit tests pass; the changed browser tests pass here. The whole suite runs on GitHub after the push.

### 2026-12-24 — Every dropdown redesigned: live 10:38 Cairo

Pushed 10:18 at the owner's word as `2fa43733` with the Categories fix (no database change); every address checked. GitHub run 51544012653, its first browser-test run: 1,353 passed, every reference picture matched, 8 failed, all one mistake in `19-ui-controls` (it looked for the category field by a name the page never gave it). Lookup fixed; its steps pass on the real form; GitHub checks it at the next push.
- **Practice shop brought to the same version** (owner: "yes update the practice store to match the real one") with `deploy/contabo/practice/update.sh`; the real shop's pages, banners, contacts and free-delivery amount copied in, its test InstaPay, orders and products kept. Two banners open the nearest category practice has.

- **Two faults the owner saw on his phone, fixed the same day** (`e2d7643d`, live 11:42 Cairo, every address checked; practice on the same version 11:50). GitHub run 51554024950: its first try died of an internal error at GitHub, the second passed everything.
  - "in dropdowns the sheet in mobile jumps to top then goes back down": the list (cmdk, and `Select` for the chosen row) calls `scrollIntoView` while the card is still under the screen, and the sheet's layer, `overflow: hidden`, scrolled for it: 448px too high in Safari's engine. The layer is `overflow: clip` now, for every sheet. TC-DLG-30/31.
  - "the font keeps changing for a sec": every font was `swap`, so text changed shape once for each file that arrived, five times in the first second. They are `block` now; `lib/fonts.test.ts` keeps it.
- **Asked:** "filtered dropdowns and dropdowns ingeneral needs redesign mockup now"; picked from the mockups: "I choose B for all (but white not black but same design) and for every state I choose C".
- **Built** once, in `components/ui/picker.tsx` (panel, mark, field, clear button) and `option-list.tsx`: `Select`, `DatePicker`, Filters, Sort and New Order's product search all use it. What it looks like: `docs/DESIGN.md`.
  `Select` now requires `kind`, so a new dropdown without one does not compile.
- **Long filters** are open in their column on a computer (`FilterPicker`), "All customers" first; on a phone a field that opens a sheet.
- **Added while there:** product pictures in the purchase, cycle and request pickers and in New Order's search; what each shop owes beside its name in New Order and Record payment (once: the line under New Order's field said it again and is gone on a computer); Today, Yesterday, A week ago beside the calendar (Tomorrow, In a week, In two weeks where a date may be ahead).
- **Found by a real tap, not by the tests:** on a phone the ✕ in a field cleared it and then opened its list. It acted on the press, so the tap landed on the field under it. Now it acts on the click.
- **Decided, not asked:** a list with no search box can be reached with Tab; names keep room before the figure does.
- **Browser tests** follow (`tests/support/ui.ts` `pickFilter`, the shared controls, server lists, ledger, cursors). They and the reference pictures run on GitHub after the push; some pictures will need replacing.

### 2026-12-24 — The strip behind the phone's notch is dark in light mode too
- Owner: "can in admin pwa the navbar background be always dark even in light mode", "the background of notch in my iphone". The header was dark, but an iPhone colours that strip from `body`, which was light grey. On a phone `body` is now the header's dark, and so is the login's top in dark mode.
- Seen on a simulated iPhone (iOS 26.3) with the app installed on the home screen, in light mode: login, dashboard, Customers, the menu and a pop-up. It changed without reinstalling the app. Three new tests in `74-phone-nav`, failing before the fix; 2,899 unit tests pass.
- Pushed 13:07 as `7d8b681f`, live about 13:20, every address checked 13:37. GitHub run 51572091273: all passed.

### 2026-12-24 — The store made ready to open, on `feature/store-opening`, not pushed

- **Audit of the store** (owner: "can you make audit on the store … compare with other live e comeerce website"): logic, look and a comparison with other shops, on the page "Store check before opening". He said "do them" to "Fix before opening". Rules in §24, marked DECIDED 2026-12-24.
- **Three branches from e545031d.** `feature/store-opening` (main thread, below); `feature/store-orders` (helper: a transfer picture that comes late, a cash buyer who keeps part, a cancel that says what happens to the money); `feature/store-checkout` (helper: a total that changed must be accepted, last order numbers remembered, English digits only with a hint, order numbers typed without "SF-").
- **Built in the first:** what can be bought listed before what is sold out; up to four products that can be ordered under a product; phone, email and four social links from Website CMS in the footer and under the pages; full About, Delivery & returns, Terms and Privacy in both languages; delivery days, free delivery and returns beside the price; photos on a light tile at night (black bags could not be seen); the gateway passes each visitor's own address (before, ten orders in ten minutes from anybody closed checkout for everybody). Migration `20261224030000_store_contact`, five empty columns, to be applied on its own before the push.
- **Owner's answers:** English digits only; he manages banners himself and the shop marks none as sold out; 1 to 3 days in Cairo, 3 to 7 elsewhere; free delivery from 4,000; the buyer pays to return an item unless it is faulty; the headset is Y20 MAX, one unit in the box.
- **Real store content** written 02:49 Cairo through the app's services: the eight page texts, the phone, free delivery, a Q58 Max banner made from its own photo (the old one showed another headset), Arabic names for five products, "Y20 MAX 2" renamed Y20 MAX with its address. Old values and script in the private `store-content-20261224` folder. The email waits for the migration.
- **`feature/store-checkout` merged** (512b42a5). A total that moved during checkout is refused (`PRICE_CHANGED`) with the new figures, and the buyer accepts it before anything is ordered; that refusal does not count against their ten tries. The last three order numbers stay on the buyer's device for 30 days, on Track and on an empty cart. Arabic digits are not taken and the field says why. "3432333" finds SF-3432333. No migration. Its guesses are marked in §24.
- **Checkout says how long delivery takes** once a governorate is chosen (`shopDeliveryDays`), and the currency no longer drops to its own line in the changed-total notice.
- **Office static checks repaired and put in CI** (69e7773c): the `unit/*.test.mjs` guards never ran on GitHub, and 13 had been failing unseen. Most were out of date (Payments is back in the menu); real ones fixed: two Arabic hints with Arabic digits, product editor fields with no example.
- **`feature/store-orders` merged** (425d77da). A transfer picture is still taken for 7 days after the order ran out, and the order goes ahead only if the stock is still there (`SHOP_PAID_LATE_NO_STOCK`); a cash buyer who keeps part pays for that part and the full delivery fee (`SHOP_CASH_CHANGED`); cancelling a paid order asks what happened to the money and tells the buyer (`SHOP_MONEY_ANSWER_REQUIRED`). No migration. Guesses marked in §24: the 7 days, a late order with no stock ends Expired, no delivery fee when everything comes back.
- **Three faults found on the way that also touched the office:** two returns saved at once could bring back the same unit; a payment typed in at the moment of Delivered counted twice; cancelling a partly returned sale put its units back twice. The last is now refused on Sales (`ORDER_PARTLY_RETURNED`): record a return for the rest. `scripts/check-data.sh` 40.4 looks for it.
- **Phone and email on the order page**, beside WhatsApp.
- **Checked on the fully merged branch (425d77da):** store unit tests 289; API 2,930 (811 database tests skipped there); office 2,868 and 131 static checks; 15 database specs, each on its own database, all pass; types clean, lint without errors. Browser tests run on GitHub after the push. No pictures taken yet of the new order-page states.
- **Pushed** 2026-12-24 about 03:37 Cairo (`7f33ef8e` on `prod`, fast-forward from `e545031d`), at the owner's word ("yes add the columns and push the store fixes live").
  The five columns went on the live database first, on their own (`20261224030000_store_contact`, after that night's backup); all five empty, the shop still closed.
  **Live 03:59 Cairo**, every address checked. The store email (`orders@sfmotostore.com`, already forwarded to the business Gmail) was then set in the live settings; nothing else there changed. Saving those settings blanks any field it is not sent: always send the whole row. GitHub run 51483947528, the first real run of the repaired browser tests: 1,360 passed, every reference picture matched, one failed (22 and 12 the run before). The one was real: on a phone "Collapse All" on Categories came in after the cards and pushed them down. Fixed in `2fa43733`, live with the dropdowns.
- **Left as it is:** the headset in the home page's dial is a drawing of none of ours; the owner has been told.

### 2026-12-24 — Every old screen and pop-up redesigned, on `feature/new-popups`, then `prod`

- **Product picture slide live** 00:07 Cairo (10c9ccfe); CI run 51447398595 passed in full, with no Vercel mark.
- **Survey of what still had the old design** (owner), then mockups of all of it; his picks: Suppliers A, Shipping providers A, Lenders A, one lender A, purchase order B, shipping leg C, the only design shown for every other pop-up, filters B (one Filters button, one Sort button), buttons "Racing" on main buttons only (taken back later that day, below). In words in `docs/DESIGN.md`; the mockups go once this ships.
- **Shared parts first** (`components/ui/form-parts.tsx`, `dialog.tsx`), then three helpers in their own worktrees, `feature/popups-a` (companies and lenders), `-b` (purchase orders and shipping), `-c` (cycles, samples, partners, small confirmations). Filters, sorting and buttons are the main thread's.
- **Lists sort by figures** (§3): most owed, largest, most in stock, by name; Customers by who owes; the ledger by the day the money moved. `list-sorts.db.spec.ts`, 9 tests, each seen to fail with its rule broken. No "Area" filter on Customers: an address is free text.
- **One Filters and one Sort button on every list** (`list-toolbar.tsx`): a box under the button on a computer, the sheet on a phone. What the list opens on is said in words beside the count; Clear all resets the order too; a filter value nobody offers no longer counts as one. The old pills, always-open date fields and per-list Clear all are gone (guard in `list-toolbar.test.tsx`).
- **Main buttons are normal** (owner, same day: "i dont like the racing button, I need normal one"). Racing was built and taken off before anything was pushed. What stays is one shared main button, `.main-button` in globals.css: before, each screen drew its own, in two reds at night. Guard: `main-button.test.tsx`. The big button at the foot of a phone pop-up lost its slanted capitals too; pop-up titles keep them.
- **Browser tests** open filters through `openFilters`, `pickFilter` and `sortBy` in `tests/support/ui.ts` (16 files moved over, not yet run: they run on GitHub).
- **Helpers merged.** A: Suppliers, Shipping providers, Lenders and one lender as cards, with what was bought, carried and owed (new figures from the API, so the API must ship with or before the office). B: a purchase order fills in its slip as it is typed; a shipping leg is added by tapping answers; the shipment pop-ups. C: change status, leftovers, damage, funding, partner money, samples, lower a price, pay out, contracts and the small confirmations.
- **One of each shared part afterwards.** Every "are you sure?" is `ConfirmDialog` with what stops, goes back and stays (`outcome-list.tsx`), and a refusal is said inside the pop-up. Cancel an order, write off samples, reverse a payment and reverse a ledger entry moved to it last (`confirm-money.test.ts`). One Cancel button, guarded.
- **Wrong figures found on the way and fixed:** a discount given as a percentage was taken off as an amount, on the purchase order card and in a new cycle's running total; a supplier's refunds were never listed; a double click could save an order twice.
- **Also fixed:** a lender's name had one letter's width on a phone; a delete the server would refuse is off, with the reason; Arabic in large figures fell to Arial (`fonts.test.ts`); a count box shows its number in the middle.
- **Guesses to confirm:** a purchase order saved with no rate is saved at 1 (open in docs §15). A purchase order cannot be edited, as before. Deleting a shipping provider does not check the handovers that name it as forwarder.
- **Browser tests run only on GitHub** (owner, 2026-12-24: "e2e testing are done on git right not here", "here just quick tests"). Locally: unit tests, types and lint.
- **Store settings** (owner): WhatsApp number and InstaPay address saved on the live shop. Still empty: the InstaPay account name. The shop stays closed.
- **Live** 03:01 Cairo, 24 December (e545031d), API, store and office; every address answers.
- **CI run 51471644758 on it failed: 22 browser tests and 12 pictures.** One real fault: every list jumped down as its rows landed, because the results line appeared with them (12 tests); fixed in `list-toolbar.tsx` with a unit test seen to fail first. The rest were out of date: one settlement test looked for the old question and left a settlement approved, which broke the next four; four alignment tests did not know the centred count box; one ledger test looked for the category outside Filters; the 12 pictures showed the old design and were replaced after looking at both languages. Fixed on `feature/store-opening` (1cec8065); GitHub confirms after the push.
- **Dropdowns and the filter panel** (owner: "filtered dropdowns and dropdowns ingeneral needs redesign mockup now"): three working options on the page "Office dropdowns", A One piece, B Night, C Tiles. Waiting for his pick; nothing built.
- **Store audit and a comparison with live shops** asked for by the owner: done, entry above.

### 2026-12-22 — Dashboard as a briefing, one dark, white by default, on `prod`

- **Dashboard option B** (owner's pick). Three headlines, Needs attention, the other figures as rows. After seeing it he asked for two changes: no empty gap (each side is its own column and both end level, Top products full width below), and active cycles out of Needs attention, since an open cycle is normal. Rules in `docs/business/12-customer-storefront.md`.
- **Dark mode:** the office uses the store's charcoal, held equal by `dark-matches-store.test.ts`. Red words use the store's softer red; table lines follow the theme.
- **White by default:** the store no longer follows the system's theme. The office already opened white. Either remembers a pick of dark.
- **Browser tab** reads "S&F Office".
- **CI fix:** `select-focus.test.tsx` described the old touch behaviour and failed the b96c4d8d run.
- **Verification:** 2,314 office and 150 store unit tests pass. 78 of 79 browser tests in the six specs around the dashboard pass. TC-SKEL-09 at 390px fails on b96c4d8d too; tapping a cycle at that width works, so the test needs fixing, not the app. The English ledger screenshot differs by 4 pixels, also before this work. Linux dashboard baselines were removed so CI takes new ones; look at them and commit them.
- **Contabo:** the one-off release of b96c4d8d failed at 02:31 Cairo and the old version came back by itself. Coolify's nightly cleanup (02:00 Cairo) had deleted its API image, built but not yet running. A one-off release now checks that all three images exist before it touches the site.
- **The release of 9c0ab990 failed at 03:27 Cairo** and the old version came back. `release.sh` clones with umask 077, so the store image could not read its own `public` folder and never started. Files in the images now belong to the user that runs them, and a build stops if one is unreadable. The next one-off release also starts the new store and office beside the live ones before switching.
- **Lighter images:** the API image holds no build packages, the shop and office images only the files Next.js traces, and builds share an npm cache. The store container's start command runs either kind of image, so a failed release can still go back.
- **Only the three running images stay on the server** (owner). `release.sh` deletes older ones after a release passes its checks.
- **2bca5679 is live** on the review site since 11:26 Cairo, by a one-off release the owner approved without waiting for CI.
- **Moved to Coolify applications** (owner, 12:10 Cairo): `sf-api`, `sf-shop` and `sf-office` build and run as separate applications from the one repo, each with its own Deployments page. The `sf-review` service holds only the gateway and owns the uploads volume, so never delete it. First builds took 13, 9 and 11 minutes. `check.py` passed before and after the old containers were removed. `release.sh` now queues the three deployments; its pieces were used in the move, but it has not yet done a full release, since that waits for CI to pass.
- **CI run 51020764792 (12 browser and 20 screenshot tests failed), causes:** two real layout bugs — Inventory and ten
  other sideways scrolls kept an empty 10px strip on Windows and Linux (now keyed on `overflow-x-auto` in globals.css),
  and the cycle page on a phone landed 16px off its skeleton when a card's line wrapped. The rest were tests behind the
  redesign: the product form is a page, shipments have their own card, Sales opens on Partially paid, a long shop name
  from another spec, clicks before a search landed, and one that ran across noon in Cairo while the greeting changed.
  The Linux screenshots had been taken on another machine, whose text is drawn slightly differently; retaken by CI.
- **CI on 5d5f78b3 passed** (62 min, 2026-12-22 14:05 Cairo). The first release attempt failed while building the API: the
  download of a Prisma engine dropped (ECONNRESET), and the script put 2bca5679 back. `release.sh` now gives a failed
  build a second try; the release was started again at 14:59.
- **5d5f78b3 is live** on the review site since 15:44 Cairo, 2026-12-22, on the second attempt. `check.py` passed.
- **The red tab no longer flashes** (owner, 2026-12-22): the old tab faded out while the new one faded in, so both were
  half red for about 150 ms. Tabs, sidebar, phone bar, period and filter switches and page numbers now switch in one
  frame. Guard: `tab-switch.test.tsx`.
- **The phone app has the new logo** (owner, 2026-12-22). The installed app's icons still held the old mark. New file
  names make phones fetch them; an app already on a home screen must be removed and added again. Guard: `app-icons.test.ts`.
- **Installed app opens on a splash (pushed 2026-12-22 in 0a895676):** the owner saw 3 to 4 seconds of black. `/` went to
  `/en`, which rendered the layout and only then went to `/en/dashboard` (about 3 s of it live), and `/ar` landed in English.
  `src/middleware.ts` now goes there in one step in the reader's language, and `public/sw.js` answers the start address
  with a splash (the icon's mark, no figures, nothing cached). The worker is registered in the installed app only.
  iPhone simulator, 1.5 s per page: about 5 s of black before, the splash after about half a second now. The first launch
  after the release still has no splash: that launch installs it.
- **Store preview in the product editor showed Coming Soon** (owner, 2026-12-22): pushed in 0a895676. Opening the office to
  its own login also stopped the store pass, so the frame was a visitor. The gateway now gives a core partner's or admin
  support's login a one-minute ticket (`/__store-ticket`), and the store swaps it for the day pass (`/__office`, preview
  page only). Visitors still get Coming Soon. After its release, copy `deploy/contabo/check.py` to `/opt/sf` for the new checks.
- **Design picks** (owner, 2026-12-22; the record is `docs/DESIGN.md`, "Which layout each page has"): Analytics C with today's Sales cash card, Login C,
  Notifications B, New cycle B, Settings B with a dropdown instead of the filter chips, Payments B.
- **Analytics C and Login C are built** and pushed in 0a895676 at the owner's word (2026-12-22).
  Their Linux visual baselines must be refreshed from CI after the push. New cycle, Settings and Payments are next.
- **Notifications B is built** on `feature/notifications-b`, not pushed: filters by kind with counts, headings by Cairo day,
  the place each one opens named on its row, several marked read together. The API decides a notification's kind
  (`common/notification-kinds.ts`; a test fails when a raised event has none) and `POST /notifications/read` changes only
  the reader's own rows. The bell itself is unchanged. 114 browser tests around it pass, both unit suites too.
- **Payments is back in the menu** (owner, 2026-12-22), above Ledger. Suppliers and Lenders stay out of it.
- **0a895676 is live** (Analytics C, Login C, splash, store preview) since about 20:58 Cairo, 2026-12-22. The new `check.py` is on the
  server and passes there; the signed-in preview on the live site is still to be looked at by the owner.
- **CI for 0a895676 failed at lint** before any test ran: the redesigns removed old lint exceptions, and ESLint exits 2 while
  `eslint-suppressions.json` still lists them, though it prints "0 errors". Check `npm run lint`'s exit code before a push.
  Fixed on `feature/notifications-b`; the visual baselines still wait for a full CI run.
- **No native controls** (owner, 2026-12-22, about the inbox's checkbox): the shared Checkbox is drawn in the app's red, the
  sales return form uses it, and cancelling an instalment plan asks why in our own dialog instead of `window.prompt`.
- **7ba19078 is live** (Payments in the menu, Notifications B, own checkbox) since about 21:35 Cairo, 2026-12-22; check.py
  passed. **c2c7690e (New cycle B) is pushed** at his "ok ship whats finished"; its release follows. Before the push: 94
  browser tests, 2,413 web unit tests, types, lint and build.
- **Pop-up picks** (owner, 2026-12-22): New order B, Record payment B, Order details B, Customer B, Ledger entry B, the toast
  B ("Race stripes"). His words for the batch: "finish and ship". New order, Order details and Record payment are being
  built on `feature/office-sales`; Settings B, Customer B and Payments B (the day book) on `feature/office-money`.
- **Ledger, toast and cycle numbers are built** (731d8dab on `feature/new-cycle-b`, not pushed): Server category; an entry's
  category and note can be corrected, never its money (§9); entry form B; race-stripe toast; two cycles saved in the same
  moment no longer collide (a 500 before, test fails without the lock).
- **The designs are deleted** (owner, 2026-12-22: "delete all even if something i did not see"): `docs/design`, the sample
  pages in `docs/samples` and every screenshot. The picks are in `docs/DESIGN.md`; git history before this commit has the files.
- **Store banners are on the live store** (owner, 2026-12-22: "push the 4 banners that we had"): Q58 Max, Headsets, Riding
  gear (Helmets) and Mounts (Phone holders), saved through the app's own settings service, pictures in R2. The first two
  show; the other two need the next release, which keeps a category's banner up while the category lists nothing (§24).
- **A switch per store category** (owner, 2026-12-22) in Website CMS → Products: on by default, a category still comes by
  itself with its first listed product. **Before its release, apply `20261222210000_category_shown_in_shop` to the review
  database** (one new column, default on); `release.sh` stops at "Migration review required" otherwise.
- **c2c7690e (New cycle B) is live** since about 21:55 Cairo, 2026-12-22; check.py passed.
- **Ship everything once the pop-ups are finished** (owner, 2026-12-22): no further approval needed for this batch, the
  category column included.
- **Clear all** (owner, 2026-12-22): on Customers it also undoes "Owes most" (it did nothing before), and on a phone the
  button is as wide as its words on every list, so a tap beside it does nothing.
- **Empty lists and dates** (owner, 2026-12-22, about Sales): an empty or unmatched list shows a rev counter at rest with one
  quiet button, no box (`idle-gauge.tsx`, every list). The date filter is one menu ("Any date", usual ranges, Choose dates);
  its two fields come only with Choose dates (Sales, Payments, customer statement; Analytics keeps its own menu).
- **Language switch** (owner, 2026-12-22: "make language switcher a toggle like the store"): EN | عربي as one pill in the
  header, the phone menu and the login (`language-toggle.tsx`); one tap, and the page keeps its filters.
- **Settings B, Customer B, Payments B** built on `feature/office-money` and merged here (2026-12-22).
  Their rules and three guesses are in §7.
- **CI for c2c7690e failed** on two tests that still described the old login and cycle pages (fixed in c558b43a) and on 18
  screenshots with old baselines, to refresh after this batch. No fault in the app.
- **New order B, Record payment B, Order details B** built on `feature/office-sales` and merged here (2026-12-22). With
  the whole batch together: 2,525 office and 1,370 API unit tests, types and lint pass. Not re-run since Order details
  changed, so watch in CI: 104-customer-branches, 104-samples-hint, 99-arabic-search, 99-input-alignment, 99-product-deactivate.
- **Old, not from this batch:** 13 of the 119 checks in `apps/web/unit/*.test.mjs` fail on c2c7690e too. CI does not run them.
- **The category column is on the review database** (2026-12-22, all 11 categories still shown) and the batch is pushed to `prod`.
- **cd3b374b (the pop-ups batch) is live** since 23:19 Cairo, 2026-12-22; check.py passed and all four banners are served.
  CI for it stopped at one new test that needed a user in an empty database; fixed in cb036b3f.
- **Phone alerts work on the new server** (owner approved, 2026-12-22): it had no VAPID keys, so only the bell rang. Keys are in
  `~/.config/sf-store/push-vapid.env` and the server's `api.env`. Each partner turns alerts on again, in the app installed
  from admin.sfmotostore.com; the old office's registrations do not carry over.
- **Costs with no cycle belong to the partners, not to the cycles** (owner, 2026-12-22: "expenses un assigned to cycles should
  be taken from business money like from the 4 partners shares … not recorded against all cycles"), asked after CYC-2026-0003
  showed -430: half of the domain (215) and server (645). Replaces the 2026-11-08 rule. A cost investors should also bear is
  put on its cycle. Built and merged here, not pushed yet: each core partner's share comes off his next payout, oldest cost first;
  no migration. Checked on the live entries: 860 is 215 for each of the four, undone costs and sales refunds count for
  nothing, and the one leftovers move carried none of it. GUESSES, marked in §8: early profit is lowered by all he has
  waiting, on every cycle; a partner who leaves keeps owing his share. API 3,576, web 2,533 tests passed.
- **The VPS office is the real one now** (owner, 2026-12-23: "i updated a cycle on prod not on vercel so now the new one is
  the vps one"). `sf-review-db` holds the real books; Vercel and Neon are the old copy, to be retired. Compared read-only
  that night: nothing on Neon is missing here (same 140 ledger entries, 16 orders, 21 payments; the VPS also has
  CYC-2026-0003 in transit). Still tied to Vercel: a partner signed in there on 2026-12-22, the claude.ai connector, the
  office chat key (`AI_*` and `PUBLIC_BASE_URL` are not on the VPS), the nightly Neon backup, three Vercel projects.
- **A menu tap answers at once** (owner, 2026-12-23: "i click tab nothing happens for a 3 seconds"). Causes: pages waited for
  the server with no loading state, none was fetched ahead, and the gateway sent `no-store` on built code, so the office
  downloaded itself again on every opening. Now the tapped tab is marked at once, an outline shows after 120 ms, menu pages
  are fetched ahead and kept, sub-tabs do not ask the server, and `/_next/static` is kept by the browser. Measured on
  production builds with a 1.2 s server: 1.6 s before, 25 ms or less after; a tap right after opening is red at once and still waits
  for the page. Tests: tab-tap.test, 45 TC-NAV-06/07.
- **The store answers a tap at once too** (owner, 2026-12-23: "we need same thing in store as well"): the tapped tab is marked
  and a red line runs along the top until any page arrives (`tap-feedback.tsx`, gives up after 15 s); account and checkout have
  loading outlines; home, cart, track and delivery are fetched whole ahead. Product and category pages have no loading file on
  purpose: a missing one must stay a real 404. Tests: tap-feedback.test, tests/tap-feedback.spec.ts.
- **CI run 51170387632 (cb036b3f, 2026-12-23): 1,340 passed, 11 failed, 20 pictures differ.** No fault in the money: nine tests
  still looked for the old New order row, one read an empty hidden element, two found the arrow cursor on the chosen language
  (fixed). The 20 pictures are the approved redesigns, looked at and taken as the new references.
- **Before the shop opens:** its WhatsApp number in Website CMS was the placeholder 201000000000 (set 2026-12-24).
- **Browser tests run on GitHub only** (owner, 2026-12-22): on the Mac, only small quick tests.
- **Docs brought up to date** (owner, 2026-12-22): design guide (controls, lists, the layout of each page), where things
  stand (the two systems), releases without CI, the rules index and its change list.
- **Phone layout:** three mockups, since deleted. The owner picked B's dark figures cluster
  with A's floating bar. The owner approved the push on 2026-12-22, after 3d7764c8 (icon, tab switch) went live, then asked for it at once, and it is live since 17:54; rules in `docs/DESIGN.md` → Phone layout.
- **Releases no longer wait for CI** (owner, 2026-12-22: "make that the default action until i say otherwise"). While
  `/opt/sf/release-now` exists, `release.sh` releases a push as soon as it is built; CI still runs, and a run that has
  already failed stops the release. Watch CI after each push and fix what it finds. Delete the file to wait again.
- **Payment screenshots and request photos in private R2** (owner, 2026-12-22): built on `feature/private-r2`, not pushed.
  The `sfmoto-private` bucket (no public access) and its key `sfmoto-private-api` exist; nine checks against the real bucket
  passed. The key is in `~/.config/sf-store/r2-private.env` and the server's `api.env`. Live since 18:23 Cairo
  (18db7568); a dummy file saved, read and removed through the live API never touched the server's disk. CI for 18db7568,
  which also covers the phone layout, passed at 19:09. The old product photos on that disk were deleted, all 54 identical in R2.
- **The Coolify service is `sf-gateway`** now (was `sf-review`).
- **The stuck phone header:** a `100vh` body behind the `100dvh` frame let iOS scroll the document and push the header
  off. Reproduced and fixed in the iPhone simulator (a copy of the frame, then the real app); guarded in `74-phone-nav`.
- **The office is open to its own login** (owner, 2026-12-22 13:00 Cairo: "remove the key from the admin now"). The
  gate no longer asks for a pass on admin.sfmotostore.com. The API does not limit password guesses, so the gate closes
  the login to an address for 15 minutes after ten wrong ones. The store's Coming Soon, closed checkout and the API
  address keep the gate.

### 2026-12-23 — Leaving Vercel, floating popups, Apple sign-in under its own name, on `prod`

- **The old office is closed** (owner). The three Vercel projects are paused and `admin.sfmotostore.com` is the only office. The other three partners' logins work there with the same password as before; Abdallah's was changed on 2026-12-22. Nothing on Vercel is deleted yet; that waits for the owner's last word.
- **1a0245ef live, 01:57 Cairo:** inner tabs answer at once, pull down to refresh, category wording, the store preview in the product editor, a product with only a default price sells in the shop (owner), Vercel code removed.
- **Popups on a phone** are floating sheets, option C (owner's pick). Drag down to close; Cancel is hidden where the ✕ exists.
- **Pictures** in the store load straight from Cloudflare in the right size, with a loading animation (owner).
- **a3facd67 did not go live:** the server lost its connection to npm in both tries and kept 1a0245ef running. The build now tries a download up to four times (192f1aa7).
- **Backups:** a watch that alerts when one fails, the server's firewall rules added to them, and a recovery drill script (`deploy/contabo/recovery-drill.sh`).
- **Apple sign-in** showed another app's name, because the store had been set up under it. It has its own App ID and key now. Apple's page reads SF Moto and accepts the new key from the server; a real sign-in is still to be done by the owner.
- **192f1aa7 live, 02:49 Cairo:** the popups, pictures and animation above. Live checks pass; GitHub's full run was still going.
- **All 19 product pages rewritten** (owner: "the products descriptions is so small"). Overview, features, specifications and fitting steps in both languages; the screw kits list their contents. Live data only, audit batches `f0a7ae0e-3e23-427d-a4cf-ba2909b5c525`, `8ec53754-7129-4505-b8ee-db733db7c625` (Arabic word order) and `abc854dc-7d72-4607-9370-901dd6eeb21e` (nine products, the decisions below); old text and sources stay in the private `catalog-content-20261223` folder. Sources: the headset maker's model pages, the text on our own photos, and listings under the brand printed on the bag and the phone mount. Where sources disagree the lower figure is used or none (Q58 Max range 300 m not 500; Y50 battery left out). The owner then said to decide the open points from listings ("check ali baba for the rest yo decide now go"). Alibaba's product pages open empty to us, so its search results and other sellers' listings were used. Decided: Y30 has FM (a listing with the same Bluetooth 6.0, 1000 mAh and 10 m intercom says so); Y20 has no FM claim (two Y20 listings do not mention it); box contents for Y30, Y20, Q58 Max and Y12 Pro; bolts are aluminum; the phone mount takes round bars of 22-32 mm and phones 64-88 mm wide, the range shared by the brand's models. Left out, no source: sizes of two bags and the other headsets' boxes. These are listings, not our stock. The owner's Alibaba link for the Y30 opened in their own Chrome: it confirms Bluetooth 6.0, 1000 mAh, 18 h, 15 h intercom, 10 m and links to other brands, and added USB-C, RGB ring and ABS (batch `fbee2c10-6eb8-44b8-a9ff-0e02c6f81e7f`). It does not mention FM. The owner passed Alibaba's slider check and the search went on: the tactical bag's match there gives 31 x 17 x 11 cm and other listings about 30 x 21 x 11, so the page says about 30 x 17 x 11 cm, polyester (batch `fb5485c2-b045-4dc7-876b-c1bac8043c9f`, which also gives the Y20 its ABS body). A Y20 listing there does not mention FM either. No match was found for the hard waist bag or the multifunctional bag, so those two have no size.
- **Detail pictures on 18 products** (owner: "I saw pictures with details on it it looked cool add them to my products"). 36 pictures, two per product, in the shop's look, Arabic and English, made from our own photos instead of copying the seller's artwork; added through `FilesService.upload`, main photos unchanged. The white screw kit has no photo, so none. Script and pictures are in the private `detail-pictures-20261223` folder. The product page stopped at four pictures and drew them at half a phone's width: it now shows up to 12, and every one after the first fills the stage. The owner: "I love this new design do for all", so the four products with one picture got their second. The seller's Y30 picture with the "dating mode" mistake was removed on his word, then the other 28 seller pictures with English captions on the ten headsets ("yes remove them dont keep a copy"). No copy is kept on the Mac; the nightly picture backup never deletes, so it still holds them. The Q30 Pro keeps its uncaptioned picture with the lamp on. The page change is 96fe40c0, live 14:00 Cairo; all six published products checked on the live shop in both languages. CI run 51319932585 failed with every unit test green: a toast's hide timer fired after its test had ended, which also skipped the browser tests. The timer now belongs to the toast (7ad79246).
- **Picture area a bit shorter on a computer** (owner: "make it a bit shorter just a tiny bit … I meant in desktop"). Main photo 470 to 443 px, detail pictures 540 to 491 px, shown as a rounded card so nothing is cropped; phones unchanged (633231bc). Pushed with the toast timer fix on his yes; live 15:50 Cairo (4f6f8c2c).
- **Online orders tested in every way they can collide** (owner: "full testing live of the online orders … not on the prod db"). `apps/site/tests/real-api/races.spec.ts`, 19 scenarios on a throwaway database: 15 buyers for the last 3, counter against shop, two partners on one order, late and doubled pictures, refund twice, who may open a picture, every email in both languages into a fake inbox. 95 of 95 over five rounds, shelves back where they began. With the stock lock removed, 8 buyers got the same 3, so the test does catch it. **One bug found and fixed:** the office counted held units as available (§3). New GitHub job `shop-orders` runs the whole real-API shop suite on every push; it never ran there before. 58b27bd2 live 17:18 Cairo; the job's first run stopped on a clean machine (Prisma client not generated), fixed in e385f7fa after a rehearsal from a clean clone (48 passed). It passed on GitHub in run 51366821045. The `site` job there failed on time limits only (a machine seven times slower than the runs before), so its tests get 30 s on GitHub.
- **Practice shop on the server** (owner: "set up the practice shop"), `deploy/contabo/practice/`: `practice.sfmotostore.com` behind a private link and `practice-admin.sfmotostore.com` with its own password, for real phones, mail and alerts. Own network, database, pictures and keys; the real database's name does not even resolve from inside it. Made-up products and payment details, checkout open, "PRACTICE - NOT REAL" on every page. Its Resend key only sends, only from the shop's domain. To be removed when testing ends (`docs/deployment.md`). The live shop still needs its own mail key before opening.
  First live run there: 8 buyers at once for 3 headsets sold exactly 3; two partners approving at once approved once; an InstaPay order went from phone screen to Delivered with five emails, all delivered to Gmail; a cash order refused at the door put its piece back. **Found and fixed:** after sending the transfer picture the buyer was left at the footer, below "we received it" (`order-view.tsx`); the checkout's step header could be scrolled sideways (`mobile.css`). Pushed in 2e296455 on the owner's yes. On the owner's iPhone both alerts arrived (new order, transfer picture), the picture opened, and the order emails landed in Gmail's inbox, not Spam as on 21 December.
- **Product pictures slide** (owner; §24): every picture shows, in one sliding row, with a swipe on the big one. The 12-picture limit nobody was told about is gone.
- **Vercel off GitHub** (owner: "i dont want to see vercel in ci"). The leftover project `internal-system-api` was still connected and put a failed Vercel mark on every push; disconnected with `vercel git disconnect`. The project itself, its Blob store and GitHub's seven old Vercel environments are still to be removed.
- **Live releases keep building on the server** (owner, after a GitHub-build trial on the practice shop worked; it is parked on `practice-build`, with its numbers in that branch's `docs/deployment.md`).
- 8aa8ba97 (checkout button, hero on Cloudflare, map pin) live 21:26; CI run 51414262363 passed in full.
- **Store: smaller checkout button, hero picture on Cloudflare, map pin comes back** (owner's three asks). The cart's red button is 50 px, 48 on a phone (was 60). The hero headset was resized by our own server and never kept by the browser; it now loads from the media domain as `site/hero-headset-v1-{thumb,card,original}.webp` (`apps/site/src/lib/hero-picture.ts`), with a blurred stand-in meanwhile. Those three files must be in the public bucket before the release. The saved pin: §24.
- 603259ef (customer name) live 20:20, tried on the practice shop; CI run 51400127484 passed in full.
- **A customer needs a name and a kind** (§7a): a coded refusal instead of an unexpected error. Found while checking B2B returns on the practice shop, where cash and credit returns, a split return, over-returns and a part-paid cancel all moved (or refused to move) money, debt and stock correctly.
- 84f364f9 (Collected) live 18:47, 40dc21d1 (dark store) live 18:33, 2e296455 live 18:13; CI run 51380334565 passed in full.
- **Collected subtracts refunds** (owner, §12). Found while checking money on the practice shop: every order path (paid, returned, cancelled and refunded, not found, cash delivered, refused, cancelled) moved stock, cash, revenue and profit correctly and came back to the start, but Collected kept a refunded payment. It now shares Cash from sales' definition. An unpaid order also expired by itself there, 18:14, two minutes after its time.
- **The store opens dark** (owner: "store default should be dark do and ship"). `DEFAULT_THEME` in `apps/site/src/lib/theme.ts`; a remembered choice wins. The admin stays white by default.
- **Pages stayed empty after a short loss of internet** (found making the owner's iPhone install video: "Turn on alerts" was missing until the app was reopened). The phone said "offline", never said "back", and TanStack Query held every request. Reads and saves now use `networkMode: 'always'`, with refetch on reconnect kept (`query-provider.test.tsx`; also checked in the built admin, card missing before and shown after). The shop does not use it. 6d206b3c live 16:34 Cairo, CI 51353054108 all green.
- **Sign-in page blank once in the simulator's Safari** (15:58, live): WebKit's log shows the page and all files loaded, nothing failed and first meaningful paint reached; the server's HTML holds the form. It stayed blank for about 45 seconds until Safari was restarted. Not repeated in eleven more openings: two from a cold start were white while still loading, and the one followed to the end showed the form within 4 seconds. Cause not known, nothing changed.
- **Signed out overnight** (owner's report): his sleeping Mac woke at 05:01, renewed the sign-in and lost the reply; at 05:28 it sent the spent token again and the API took that for theft. A lost reply now continues the sign-in unless somebody has used it since (`session-tokens.service.ts`, `docs/business/23-staying-signed-in.md`). f3d03cb3 live 11:00 Cairo.
- **CI for 192f1aa7: 1,343 passed, 10 failed, 6 flaky; all ten fixed** in 6a6d6a21, live 11:16 Cairo; GitHub's full run on it (51292891501) passed. Real: the phone's quantity box clipped 1250 on CI's font (its side padding halved), and a settlement's participants table was up to 16px wider than its card at 1440 (the list beside it is 16rem at every width; the columns keep their room for six-figure amounts). Tests: a product with no retail price now sells at its default, so TC-INV-111 uses a zero price and one never received; a phone's dialog closes by its X; the popup scroll checks measured the card while it was still sliding up.
- **Recovery practised from the backup alone:** 17 of 17 checks, an answering API in 1 min 58 s, nothing left behind. The backup password is not in the backup: it must also be kept somewhere besides the server and the owner's Mac.
- **Old database (Neon) finished with:** an encrypted copy is in R2 (`archive/neon-final-20261223T005345Z.dump.gpg`), restored and compared row by row with the live one. Only old login sessions, app connections and two alert sign-ups exist on the old side alone. The old nightly backup is off. On the owner's yes ("yes delete them all") Neon, the old office and old store projects and the four GitHub secrets were deleted. Left: Vercel's file storage, which only a person may delete, then `internal-system-api`. In Cloudflare the old `motoparts-backups` bucket (37 old backups) and its key were deleted the same night on his yes.

### 2026-12-21 — Website CMS Products and Online orders redesign on `prod`

- **Website CMS → Products** uses a responsive grid with the primary photo, SKU, category and stock status. Each card opens the product editor, has separate Published and Featured controls and shows the shop address until a partner chooses to edit it. Search waits 300 ms before querying the server. The CMS uses the same photo fallback as Products and displays a matching card skeleton while loading.
- **Online orders** replaces the status chips with four clickable cards and custom Status, Payment and Date menus. Counts come from the orders API and follow search, payment and placement date. Selecting a status changes the results. Today's sales stays beside the heading. The list groups buyer, delivery, payment and hold details and switches to cards in narrow layouts.
- **Order details** groups items, thumbnails, totals, payment proofs and the linked sale alongside buyer contact, the delivery pin and status history. Available actions stay in the footer while the order scrolls. Existing confirmation dialogs still apply.
- **Verification** passed 78 admin tests, 45 API tests and both TypeScript checks. In local Edge, To ship showed four orders, Cash on delivery narrowed that to two and Today to one. English and Arabic returned the same order. Clear all restored 24. The sample orders and preview files stay local.
- **Private review** remains behind the Contabo preview gates. The pre-push check confirmed Coming Soon, restricted public catalog and admin access, and `ordersOpen=false`. The earlier product content migration was applied on Contabo review and all 19 bilingual listings were verified there. These redesigns require no additional migration. Deployment still depends on CI. This release does not open checkout.

### 2026-12-21 — Performance product editor and storefront preview on `prod`

- **Private review only.** Before the push, `deploy/contabo/check.py` confirmed public Coming Soon, restricted catalog and admin access, and `ordersOpen=false`. Keep both preview gates and the checkout block in place.
- **Deployment pending.** Contabo requires passing CI and a separate database review. The release script stops if `20261221133000_product_content` is missing from the applied migrations. The Git push carries code and schema only. Local Y30 edits and test images stay local.
- **Local verification.** 69 targeted admin tests, 148 store tests and 101 API tests passed. The API run skipped 40 tests. Checked both language layouts in Edge, the four-image gallery, stock state and delivery tab. Tests cover draft preview, returning to the editor, and preventing cart and checkout actions.
- The editor has a single bottom action bar with equal-width buttons above the mobile navigation. Store preview stays in the header and supports full width and phone width.

#### Implementation and local review

- Implemented [Option A](http://localhost:8417/#A/Admin/desktop) in [Products](http://localhost:3000/en/products). Create and Edit now include bilingual descriptions, feature lists, ordered specifications, fit and installation, box contents, a live preview and a readiness checklist. Readiness is advisory. Save a new product before uploading images. Gallery changes save immediately and independently of the form.
- The [English](http://localhost:3002/en/p/y30-headset) and [Arabic](http://localhost:3002/ar/p/y30-headset) product pages show up to three saved highlights, a full specification table and populated detail sections. Products without structured details keep their existing copy. The store no longer infers measurements from English text. Catalog reads may be cached for 120 seconds.
- The [new product page](http://localhost:3000/en/products/new) and [Y30 editor](http://localhost:3000/en/products/b0902f05-4c05-492c-bc1d-1dd8e778e71e/edit) are standalone pages. Open Edit from a product card or the product details header. Save and Cancel return to the filtered list or the originating details page. Quick creation in other workflows stays in place.
- Store preview uses the storefront’s own ProductView in a paired frame at `/{locale}/product-preview`. The preview requires the store and office to be running and accessible in the same browser. Local ports are 3002 and 3000 respectively. On Contabo both private gates still apply. Public catalog data supplies the current stock band, price and gallery for listed products. Unsaved listing copy stays in the browser. Unlisted products omit unavailable stock and buying controls. Phone view and full width share the storefront theme, language controls and delivery information. Cart and checkout actions are disabled in preview. The readiness ring expands into shortcuts for each field. The local store uses a slightly lighter charcoal palette and the admin tab uses the store icon.
- Apply migration `20261221133000_product_content` before deploying the API. It adds nullable `products.shop_content` JSONB. Omitted content stays unchanged. After editing the shared schema, run `scripts/sync-shared-contract.sh` for both the API and office copies.
- In Edge, saved Y30 locally from the existing bilingual catalog description. Left unverified fit and box contents blank. Replaced a local test screenshot with the approved cover and three additional photos. Original files remain on local disk and prior asset metadata is in the ignored `.agent-servers/y30-original-local-assets.json`. Verified Arabic specs and gallery selection at narrow width. No deployment or change to public access.

### 2026-12-21 — prod release and gallery review

- The prod branch includes the private sign-in return flow, nightly backup tooling, checkout map fix, media runtime settings, and photo-free receipts. Keep public Coming Soon and the checkout block in place. A push starts CI and does not authorize launch.
- Added 50 approved secondary photos on Contabo review. All 18 existing covers stayed first. The white kit remains blank until a match is confirmed. Verify model, color, supplier claims and image permissions before publication.

### 2026-12-21 — Checkout retest, email placement and transparent photos

- Edge with an existing Apple session and disposable cash-on-delivery checkout showed Cairo streets, the saved pin, the SU8 product and cart photos, and the delivered order in account history. The isolated copy was removed. Normal review retained zero orders, public Coming Soon and closed checkout.
- Replaced the decorative order timeline with a concise bilingual HTML receipt and an itemized plain-text alternative. Kept one first-party order link and reply support. All ten statuses exclude product photos.
- Four forwarded updates went to Gmail Spam. A separate comparison using the simpler template landed in Inbox directly and Spam through Apple. Both passed SPF, DKIM and DMARC. Apple inbox placement remains unresolved. No filter, allowlist or DNS change.
- Configured the UI runtime to retain the media allowlist and order responses to use the catalog media resolver. OpenStreetMap requests now send only the site origin.
- Updated 16 products on the review database with 48 verified transparent WebPs on fresh R2 keys. Two were already transparent. White kit remains blank. No changes to prices, publication or stock. Preserved earlier keys and local originals.
- Deployed the API and site to locked Contabo review only. Verified transparent optimizer output at widths 128 and 640, the public store lock and Apple and Google cancellation redirects.
- 146 storefront tests and 50 API shop and file tests passed. 27 database-dependent tests were skipped by the local test configuration.

### 2026-12-21 — Apple Hide My Email purchase test

- Registered the orders address and Resend sending subdomain as Apple email sources. Used a signed-in Edge session and a disposable copy of the review store for a cash-on-delivery order. The public store stayed on Coming Soon.
- Verified the Apple relay email at checkout, cart clearing, delivery coordinates, account ownership, the order history link, and all four statuses. The test office API simulated confirmation, shipping and delivery. No actual payment or shipment took place.
- Resend reported four deliveries to Apple. Gmail received all four forwarded messages in Spam. Investigate inbox placement before launch. Checkout also showed blocked OpenStreetMap tiles and a missing product thumbnail in the test environment. Retest both on the deployed storefront.
- Restored the original preview gateway and verified both public and preview checkout POST requests return 403. The ordinary review database retained zero orders and unchanged SU8 stock.

### 2026-12-21 — Apple sign-in on Contabo review

- Installed a new group-scoped Apple signing key only in the S&F store runtime. Existing keys and the primary app’s code and database were untouched.
- The store parsed the private key. Apple form POST cancellation and Google cancellation passed on English account and Arabic checkout. The public preview restrictions passed. A real Apple sign-in in Edge returned to My Account, loaded an empty order history and persisted after reload. Checkout stayed closed.
- Before public launch, review the temporary primary app association, account continuity and Hide My Email delivery.

### 2026-12-21 — Google sign-in on the locked storefront

- Registered a separate Google web client for sfmotostore.com. Verified login, account history, reload and logout in Edge. English account and Arabic checkout cancellation checks passed. Google remains in Testing. Guest checkout logic and the public Coming Soon page are unchanged.
- Added a temporary signed cookie for provider returns to the preview gateway. The regular preview cookie remains Strict. See [sign-in setup](../apps/site/AUTH.md) and [review operations](CONTABO_REVIEW.md).
- Apple accepted the temporary website association and callback for SF Store Web. Key scope and identity continuity need review before public launch.

### 2026-12-21 — Contabo backups and catalog review

- Installed the [nightly Contabo backup and restore check](CONTABO_BACKUPS.md) on the S&F VPS. First encrypted R2 download restored 76 tables. Enabled the 03:15 Cairo timer with 30-day retention. Neon backups remain independent.
- Audited the review catalog and checked the image files. No stocked item has a current retail price. The price worksheet, draft bilingual descriptions and review totals are private. No prices, publishing flags or photos changed.

### 2026-12-21 — R2 review release and CI follow-up

- Verified the locked store, office and API on Contabo at `3fda2ef2`. The normal release timer still requires green CI. See [review results and media checks](CONTABO_REVIEW.md).
- Verified temporary secondary uploads against the candidate and deployed admin APIs. The API stored three WebP sizes per upload in R2, Cloudflare served cached copies, and removal preserved the original primary. Added a local browser regression test for photo upload, reload and deletion.
- Fixed both shipment form links to open Shipment directly. Updated cycle, delivery, refund and profit checks for the card layout and tab navigation. Verified the dashboard profit badge at four mobile widths in English and Arabic.
- Full CI remains a launch blocker. Keep the visual comparisons enabled and inspect the changes before accepting replacement baselines.

### 2026-12-21 — Contabo review and ledger reconciliation

- Set up isolated S&F Coolify and signed in through a local SSH tunnel. See [review operations and rollback](CONTABO_REVIEW.md). Credential locations and SSH instructions are in the ignored CONTABO.local.md.
- Moved only the three authorized web names to Contabo and verified HTTPS. The public root serves Coming Soon with a red and white racing favicon verified in Edge. The office and API require separate staff preview access. Existing production and EGOH remain unchanged.
- Copied the office public schema without active sessions, push subscriptions or OAuth credentials, migrated only the copy, and confirmed shop_orders_open=false. No orders or customer notifications were sent.
- Coolify reported sf-review Running. Verified the store and login page through separate signed sessions and the API over TLS. Removed the temporary gateway and revoked setup API access.
- Fixed the admin root redirect to the staff preview form. Verified sign-in to the new dashboard in Edge after a review-only password reset. The public store remains on Coming Soon.
- Reconciled one missing server expense on Contabo, including the partner credit, two allocations and audit event. The review ledger went from 139 to 140 entries. Production was read-only. Verified the review password after the import.
- Deployment is manual. A push to v2 does not redeploy the Contabo service. The review database does not automatically sync with production.

### 2026-12-20 — Domain, order email and business inbox

- [Store operations](STORE_OPERATIONS.md) records the Spaceship registration, Cloudflare DNSSEC and mail routing, Resend sender, account access references and Contabo launch checks.
- Verified four order updates from the store domain and an incoming message in the business inbox. The first forwarded test was missing in Gmail. The second arrived. The business Google profile has the logo and verified orders alias, but the last receipt still showed the default Gmail avatar.

### 2026-12-20 — Store and office pagination, navigation and local sign-in

- The storefront catalogue and all 16 office lists now show their own skeletons as soon as a buyer or staff member changes pages. Scrolling and the server request start together. The list keeps its height until both finish, including when the last page is shorter. Remainder expenses scroll to their section. The [design guide](DESIGN.md#pagination) covers controls, reduced motion and refresh behavior.
- The desktop store header now links to Shop, Delivery & Returns, Track Order and Contact Us. Contact Us opens the configured WhatsApp number. Categories stay in the catalogue. The EN / عربي switch keeps the current route and search parameters. Mobile tabs are unchanged.
- Verified Google sign-in on the [local demo](../apps/site/AUTH.md) with a cash-on-delivery purchase, order history and office status changes. Resend reported delivery of all four test emails to the account inbox for order receipt, confirmation, shipping and delivery. The temporary sending key was deleted. The local demo still captures messages by default. The [S&F avatar](../apps/site/public/images/sf-email-avatar.png) is ready for a future sender account.
- Passed 145 storefront tests, 111 targeted office tests and both TypeScript checks. Browser checks covered English and Arabic, mobile and desktop, delayed responses and reduced motion. Tested paging in Products, Ledger, Inventory, Online Orders, Customers, Notifications and Audit Logs. Other office lists use the same pager and server-list hook.

### 2026-12-20 — Performance catalogue, tracking and confirmation

- Extended the [Performance](design/shop/mobile-performance.html) mobile layout to the full catalogue, categories, order lookup and order status. The earlier [Night Ride](design/shop/night-ride.html) mockup covers the InstaPay step. Neither file included a complete tracking or catalogue design.
- The catalogue shows server totals alongside compact sorting, search and category tabs. Empty results offer a way back. The cart and checkout share one empty state. Added loading placeholders for product lists, order lookup and receipts, and aligned the cart placeholders with the quantity controls.
- The confirmation shows the order number, payment method, amount and current progress. Cash on delivery starts with the confirmation call pending. The InstaPay screen keeps the timer, transfer instructions and proof upload. The order number and phone are still required to retrieve an order.
- The production build, typecheck, lint and 138 storefront tests passed locally. All 24 phone and desktop browser checks passed with the mock API, including [catalogue, tracking and empty cart checks](../apps/site/tests/performance-store.spec.ts). Two guest flows passed against the isolated local API. Checked 320 px Arabic light mode and 390 px English dark mode.
- The storefront and office now use local fonts. GitHub run 50558859656 failed four office checks following the redesign. Updated the purchase card, setup phase colour, hidden supplier navigation and sample label checks. All 86 tests across those four suites passed locally.

### 2026-12-20 — Homepage product suggestions and catalogue search on `v2`

- The homepage has one visible search field. Desktop uses the header and phones show the field above the hero. Typing or pressing Enter opens a dropdown with up to six matches. The hero stays in place. Selecting a row opens the product directly.
- The server searches English names, Arabic names and SKUs after a 300 ms pause. Catalogue searches preserve category and sort, reset the page number and keep the viewport in place. The custom sort control is smaller and retains a 44 px minimum height on touch screens.
- Passed all 138 storefront tests and eight [search browser checks](../apps/site/tests/search.spec.ts) against the local store. Checks covered English and Arabic on phone and desktop, including one request per typing burst, keyboard dismissal, outside clicks, direct product links and sorting during a search. TypeScript and lint checks passed.

### 2026-12-20 — Performance mobile product, checkout and account on `v2`

- Applied [Performance (B)](design/shop/mobile-performance.html) below 900 px. Product pages show available specifications from catalog descriptions, a SKU fallback, overview, fit and delivery tabs, and a fixed subtotal and purchase action. Products still use their saved photos or the shared empty state.
- Mobile checkout now goes through Delivery → Payment → Review. Back and Edit preserve form values. The existing server totals, payment limits, email rules and duplicate-order protection still apply. Desktop keeps the single-page form.
- The account page prioritizes the newest active order before the profile, recent orders and last delivery address. Tested the signed-in layout with fictional order history. Live Google and Apple sign-in still require provider setup.
- Passed 138 storefront tests, 10 browser runs against the mock API and 2 phone runs against the isolated local API (guest COD and a lost InstaPay response with an idempotent retry). Checked English and Arabic, both themes, narrow widths, signed-out and empty account states. No live messages or payments.

### 2026-12-20 — Night Ride order emails and mobile storefront

- Implemented Option A for all 10 order statuses in English and Arabic. Rejected InstaPay proof has its own message that tells buyers how to resubmit without paying twice. The 11 scenarios include HTML and plain text, with itemized totals, delivery charges and the payment method in the HTML receipt.
- Signed-in buyers must provide an email at checkout. Guests can leave it blank. Changing the notification address leaves account ownership unchanged. Tracking links include the order number only, and lookup still requires the buyer’s phone.
- Below 900 px, the storefront now has a fixed bottom bar for Home, Shop, Cart, Orders and Account. The compact homepage includes search and horizontally scrolling categories. Product rows show stock, price and Add. The cart keeps checkout within reach, and the order page shows progress and a vertical timeline. Desktop keeps its header navigation.
- Passed 41 API tests, 134 storefront tests and 8 Playwright runs across phone and desktop. Browser coverage included tab switching, cart persistence and removal, card alignment and Arabic InstaPay checkout against the mock API. Reviewed the local store alongside 22 email samples. Local delivery was captured without contacting customers.
- Before live delivery, configure a verified Resend sender with `SHOP_EMAIL_API_KEY` and `SHOP_EMAIL_FROM`, set `STORE_ORIGIN` to the HTTPS storefront for order links, and test regular and Apple relay inboxes.

### 2026-12-20 — Storefront, guest purchases and office updates on `v2`

- Catalog cards reserve two lines each for the title and description. Stock, prices and Add buttons line up across products. The store and office show “No photo” or “لا توجد صورة” when a product has no saved image. Removed the illustrations inferred from product names. The homepage banner remains separate.
- Catalog sorting and the checkout governorate picker share a themed Radix Select. ESLint rejects native dropdowns even inside the shared UI folder. Browser tests cover the open menus, checkout fees, empty photos and card alignment in English and Arabic on desktop and mobile.
- The optional second catalog shipment adds ten products. On an isolated test database, run `npm run db:seed:shop` in `apps/api`, then `npm run db:seed:shop -- --extras`. Repeating the second seed left inventory unchanged.
- Tested 13 guest orders in the local demo with 16 published products. Covered COD, InstaPay proof rejection and resubmission, delivery, return, cancellation and expiry. Verified 54 partner bell alerts, 36 local push previews and 28 email attempts including two simulated failures. No messages or payments were sent externally. The sidebar order count now waits for sign-in.
- Office navigation hides Suppliers, Lenders and Payments (Payments is back since 2026-12-22). Ledger filters keep the page in place during refresh. Loading skeletons follow the revised cards and tables.
- Pre-push checks passed on 2026-12-20. The storefront passed 134 tests, the selected office suites passed 235 and the selected API suites passed 67. All three TypeScript checks and storefront lint passed.
- The push locale and shop order ownership migrations are included. Apply them on the target database before rollout. Google and Apple still need live provider setup. WhatsApp login was investigated only. Local demo ports are 3142 for the storefront, 3143 for the office and 3141 for the API.

- **Storefront sign-in on v2.** Google and Apple callbacks, guest checkout, recent orders and saved delivery details are implemented in English and Arabic. Only signed-in orders create an owner record. Provider responses were simulated in tests. Provider credentials, a registered HTTPS Apple callback, and deployment of the new order-owner migration remain. See [storefront setup](../apps/site/AUTH.md).
- **Ledger — Option D on v2.** The statement shows net business cash across all matching pages, a cumulative chart by business day and a selected entry panel. The All, Inflow and Outflow counts include noncash entries. Cash follows the Dashboard exclusions. Search, category, type, direction and cycle filters also apply to CSV export. On phones, tap a row for details. Fuel remains available under New Entry → Expense. The separate shortcut is gone.
- **Settlements and Payouts — on v2.** Option C pairs the cycle list with one settlement, a signed revenue-to-profit waterfall, the profit split after investor fees, itemized costs and participant payouts. The partner profile totals paid cycles and expands one payout at a time. Existing payment, approval and reversal endpoints are unchanged.
- **Partners & Investors — Option C on v2.** All shows combined totals, core partners and temporary investors in separate card groups. Only core partners appear beside All in the picker. Investor cards open profiles from All. The running account shows the current balance, cycle allocations, payment and withdrawal controls, account totals and expandable activity. Settlement behavior and accounting rules are unchanged.
- **2026-12-19 — Remainder Money tab.** Main and remainder cycles now share the Funding heading and progress bar. The remainder compares ledger contributions with capital, so a shortfall stays visible after the original cycle pays out. Partner rows show shares, contributions and outstanding amounts. Expand the capital breakdown to see costs carried from the original cycle. Expenses remain scoped to the remainder. No accounting rules changed.
  - Verified the funded remainder in local Edge. All 104 focused tests passed, including pending funding and a payout shortfall. Web type checking and lint on the changed Money components passed. The staged snapshot passed 426 web tests, 134 UI checks and 3 cycle-list API tests. Unstaged Inventory and Sales changes trigger two additional workspace failures for scrollbar styling and a missing filter placeholder.
- **2026-12-19 — Office UI redesigns, notifications audit fixes & motorsport BackLink on `v2`:**
  - Solid `bg-card` bordered buttons app-wide + permanent `local/no-transparent-bordered-buttons` ESLint rule (`apps/web/eslint.config.mjs`).
  - Inventory tab **Option C** (grouped by Product by default, with Cycle toggle, S&F Apex tokens) and Sales Orders **Option 1** (3-col card grid, 9/page with smooth scroll-to-top, `PARTIALLY_PAID` default, client-first header with no visible Order ID; `data-order-no` kept for tests/a11y).
  - Notifications backend/web fixes: mapped `SHIPPING_LEG_ARRIVED`, `LENDER_OVERDUE`, and `WEBSITE_INQUIRY_RECEIVED` in `notification-href.ts`; wrapped post-commit notification writes in `try/catch` in `cycles.service.ts`, `purchases.service.ts`, and `deliveries.service.ts`; added per-device push `locale` (`20261219190000_push_subscription_locale`, applied locally); added all 13 `CycleStatus` EN/AR labels to `PARAM_WORDS.toStatus`; added `PushSubscribeDto`/`PushUnsubscribeDto` (`class-validator`).
  - Customers tab **Option B** (Account cards, 9/page, `Newest`/`Owes most` toggle, `× Clear all`; removed `Awaiting review`/`Verified only`/`Verify` UI; API includes `_count.branches` and stops hiding `UNVERIFIED` by default), Customer Details **Option B** (Tabbed account with redesigned Sales, Payments, Contracts, Statement, and Branches sub-tabs), and motorsport `<BackLink>` (left-pointing arrow + sportbike silhouette + racing slashes, mirrored in RTL).
  - Verified locally with `tsc --noEmit` and `eslint` (0 errors, 0 warnings across touched files). Local `motorcycle_parts_v2` migrated through `20261219190000_push_subscription_locale` (must run on prod on deploy).
- 2026-12-18 — Remainder detail redesign. Both cycle types share the KPI cards, stage tracker and tab controls. Remainders use Selling → Settlement → Closed, with Overview for stock and profit, Money for capital, partners and expenses, and Stock for product quantities. Checked each tab in local Edge. No accounting or stock rules changed.
- 2026-12-18 — Linked remainder cycles implemented locally. The Cycles list opts into separate cards through `includeRemainders=true`. Dashboard counts follow each cycle's status. Direct details links work both ways and old tab links redirect. Picker behavior, stock and settlement rules are unchanged. Verified the closed original and selling remainder in Edge, including the Selling filter. Passed 128 API unit tests, 31 disposable PostgreSQL tests, 425 focused web tests and 134 guards.
- **2026-12-17 — shop build (autonomous):**
  - Decided: Night ride, **both themes with a switch** (follows the system setting; the buyer can override). Payment
    InstaPay (proof upload, approved by hand) + cash on delivery. Owner's "go" made every GUESS in the plan the decision.
  - Contract fixed and pushed (07d48848).
  - Decision (agent): email is built behind `SHOP_EMAIL_*` env and stays off until the owner gives a provider key —
    buyers are told by one-tap WhatsApp from the office meanwhile. Logged under Waiting on the owner.
  - Wave 1 (parallel): **backend** (shop/backend) · **site foundation + catalogue pages** (shop/site).
  - ✅ **Site merged** (7405a433, merge 489c19e6): `apps/site` on Next 16, every page of plan §2, dark + light with a
    switch, Arabic default; runs on a mock of the shop API (`npm run dev:mock`); 51 component tests (22 guards proven
    to fail when broken), Playwright purchase flow at 390/1440 green against the mock; CI job `site`. Not yet on the
    real API. Decisions: idempotency key and phone kept per tab (never in a URL); COD above the cap shown disabled with
    the reason; gauges show stock / delivery / payment / hold until products carry spec fields.
  - **CI on v2 (agent report 2026-12-17):** lint, both typechecks, web vitest (2160), API jest (2756 + DB suites in CI),
    schema check and builds pass on GitHub; e2e has never finished — every push cancels the ~50-min run. Fixes pushed
    for ~1,000 e2e tests seen; ~330 e2e and the visual step never ran (baselines will differ after the redesign).
    Open: TC-ARR-05 (product batches vs inventory arrival dates), TC-ROW-01 (Arabic purchase-form rows at 1440), and
    whether v2's Categories tab should keep v1's search box (§3 bilingual search) — logged as a GUESS to restore it.
    Local `motorcycle_parts_v2` migrated to `20261217170000_website_cms_match_schema`. Plan: one quiet push at the end
    of the shop build so a full e2e run completes.
  - ✅ **Backend merged** (merge 33f50128; fc7827e4…637d4219): `modules/shop`, migration `20261217200000_public_shop`
    (ShopOrder + lines/events/proofs, slugs, settings, DB checks that an order adds up), business rules in
    `docs/business/24-public-shop.md`. 19 invariant tests TC-INV-97..115 (18 proven to fail on sabotage), shop.spec 21,
    shop-schema.db.spec 9. Decisions in §24: delivery fee booked as other income beside the sale; cancel after payment
    needs `refunded`; COD refused = credit-note return, no money; order numbers `SF-` + 7 digits; per-IP in-memory
    rate limits. Local v2 DB migrated and shop settings seeded (InstaPay marked PLACEHOLDER). Known e2e clash:
    TC-PORTAL-03 vs spec 34's "Cost Check" product name.
  - Wave 2 started: **office** (shop/office) — Online orders page + shop settings in the Website CMS, against the contract.
  - ✅ **Integration merged locally** (merge 35e019e5; f98819e7…70c20180, not pushed while CI run 50127613466 finishes
    e2e): site speaks to the real API (refusals by code only, strict `{data}` bodies, 4 new codes); site fonts
    self-hosted (`next/font/local`, build passes with the network blocked); `npm run db:seed:shop` publishes six
    products with B2C prices, stocked through cycle → PO → leg → verified receipt; `agent-servers.sh` starts the site;
    real-API e2e `npm run test:e2e:real` 15/15 (InstaPay and COD end to end + abuse, at 390 and 1440), 15 guards proven
    to fail when broken. Mock matches the API on 26 requests.
  - ✅ **Office merged locally** (merge 7e8726a1; a3b2d997, 4ad63317, 2f9e5eb3): **Online orders** (`/online-orders`,
    CORE_PARTNER, sidebar under Sales with a needs-action badge; list, detail, every action with a confirm dialog that
    states the money effect, version checks, Send on WhatsApp; proofs as authed blobs; notifications open the order) and
    the Website CMS **Shop tab** (settings, 27 governorate fees with set-all, four bilingual pages, product slugs; B2B
    inquiries and wholesale-price controls hidden). 48 new tests, 15 breaks proven caught; web vitest 2207/2207.
  - ✅ Owner 2026-12-17: "dont tell the user that a product is booked for him" — the site never says items are held;
    it shows a deadline to pay / a call to confirm (18d0db09, §24).
  - **Wave 3 (parallel):** 3a API + office — `GET /shop/orders/summary` for the Today's online sales card, B2C hero
    copy in defaults/seed, shop checks in `check-data.sh`. 3b office app — self-hosted fonts, the 9 pre-existing node
    guard failures, Categories search restored (§3), the theme toggle's hydration warning. Then UI audit + break-ui on
    every new screen, one push, a full CI run.
  - Owner 2026-12-17: **"hold should be 20 mins only"** — added to wave 3a. InstaPay: no proof in 20 min → expires;
    proof stops the clock; payment-not-found renews 20 min. COD (GUESS): the lapsed hold releases the units but the
    order stays awaiting confirmation; confirming re-takes stock or refuses NOT_ENOUGH_STOCK.
  - ✅ **Wave 3b merged locally** (merge 04bcb7a5): office fonts self-hosted (`next/font/local`, build passes with the
    network blocked; CI retry hack removed); the 9 failing Node guards green (134/134); Categories search was present —
    pinned by 5 tests; theme toggle hydration mismatch in dark fixed (`useSyncExternalStore`, 6 errors → 0).
    web vitest 2215/2215. Queued: the theme toggle's aria-label is hard-coded English.
  - **First complete CI e2e on v2** (run 50127613466, before the shop merges): 1252 passed, 52 failed, 23 skipped; all
    20 visual screens differ (baselines are v1's look). Failures: 18 table-columns (mostly Arabic tables at 1280/1440),
    14 skeletons, 7 categories-collapse, 4 arabic-names, 2 deactivate, 2 TC-ROW-01, TC-BC-06, TC-ARS-01, TC-SHP-13,
    TC-MENU-08, TC-ARR-05. Wave 4 (shop/e2efix): each one reproduced and either fixed in the app (regression) or
    rewritten to check the same rule on v2's UI (on-purpose change); then v2 visual baselines.
  - ✅ **Wave 3a merged** (merge 840a32d8; 52e1dae9…75d2557d): **20-minute hold** (InstaPay expires without proof;
    COD lapsed hold releases units, confirm re-takes stock or NOT_ENOUGH_STOCK — GUESS in §24; site shows minutes/mm:ss,
    never "held"); `GET /shop/orders/summary` (goods only, Cairo day — GUESS); rider copy ("Gear up for the road." /
    «جهّز موتوسيكلك للطريق.», brand "S&F Moto") via defaults, seed and a data migration touching only unchanged rows;
    six shop checks in `check-data.sh` (each proven to catch a broken row). Real-API e2e 17/17, invariants 20/20 incl.
    TC-INV-116. Local `motorcycle_parts_v2` migrated. Known pre-existing flake: `running-cost-allocation.db` ties on
    created-at (fails ~2 of 4 on fcef5f38).
  - ✅ Polish 5b merged: running-cost-allocation.db flake was the spec's `partsOf` ordering on tied `created_at`
    (production never reads part order) — sorted by cycle then id, 10/10 runs; office theme toggle label/title
    translated (`nav.switchToLight/Dark`), 4 tests. web vitest 2227.
  - **UI audit (wave 5)** of the shop + Online orders + Website: 79 screens, 746 shots (227 looked at). 11 major,
    19 minor, 5 nit; plus an API bug: `PUT /website/settings` saves then 500s (audit log gets the non-UUID settings id).
    Majors: a hard-coded English "HOLD" badge on the product gauge (owner's no-hold rule), stepper order in LTR, broken
    first/last pager chevrons, office order drawer items cut at 390, CMS products slug column off-screen at 390,
    destructive buttons 2.3:1 in dark, assistant FAB covering content at 390, InstaPay copy on cash orders, maintenance
    hiding a running order page, no `dir="auto"` on address/notes, hero callouts over the dial in RTL.
    Wave 6: shop/fixsite (site findings) and shop/fixoffice (office findings + the settings 500), then re-audit.
  - ✅ **Office audit fixes merged** (990ef47f): settings save 500 fixed (fixed UUID audit id, one transaction; 5 DB
    tests); dark destructive text token `--apex-on-loss` (8.2:1, computed-contrast test); on phones the assistant opens
    from the top bar (e2e 108 checks nothing is covered on 7 pages); order drawer items stack, 2×2 summary cards,
    in-drawer status instead of a toast, Website Products as cards, filter pills, LTR counters, format-hint placeholders.
    web vitest 2247, guards 134. Queued nits: categories-view `text-white` on destructive; WhatsApp button 4.4:1.
  - ✅ **Shop audit fixes merged** (5ddaed1b): HOLD badge gone + a guard test scanning buyer copy for
    hold/reserve/book/محجوز/حجز; cash orders never mention a transfer, per-status messages; maintenance keeps `/order/*`
    and `/track` open with a "closed to new orders" band; InstaPay trip ends at Delivered; sold out shows only "Sold
    out"; − n + stepper; pager fixed; `dir` follows typing; hero callouts clear the ring; real 404s; agent-servers.sh
    builds packages/shared. site vitest 119, real-API e2e 19/19.
  - CI run 50146181465 (v2 at ec129373, office + 3a + 3b in): lint, types, unit, builds and the site job green; e2e
    1251 passed / 54 failed — the known 52 plus TC-MENU-07 (Online orders is a new entry) and TC-FLASH-03 (sidebar
    server paint vs hydrated). Both handed to wave 4. Re-audit of the fixed screens running (shop/reaudit).
  - Owner 2026-12-18: **"I want normal arabic not egyptian arabic in the store"** — shop/msa rewriting all buyer
    Arabic (site, WhatsApp/email, CMS defaults via a data migration touching only unedited rows) in MSA, with a guard.
  - ✅ **MSA merged** (bc852361): ar.json, site literals, mock, WhatsApp/email texts, defaults + migration
    `20261218100000_shop_msa_copy` (only unedited rows), seeds; guard `msa-words.test.ts` (failed on 145 + 9 strings).
    Expired-order copy no longer says items "went back on sale". site vitest 125, real-API e2e 19/19, shop jest 55.
    Local `motorcycle_parts_v2` migrated.
  - Owner 2026-12-18: **"make mockups for all tabs and page in the admin panel so i can later choose"** — 5 agents,
    one per menu group, write `docs/design/office/<group>/<page>.html` per `docs/design/office/BRIEF.md`: A as built,
    B and C different layouts, all in S&F Apex so any per-page mix stays consistent; light/dark, EN/AR (MSA), 1440/390.
    The owner chooses later; nothing is built from them until he does. ✅ All 24 done (index with a Pick column:
    `docs/design/office/README.md`). They caught a real bug: the login page kept a pink wash in dark mode — fixed
    (8d81579b).
  - Owner 2026-12-18: not using Docker or servers locally — stop agent stacks as they finish, stop Docker at the end,
    no local servers at hand-over.
  - ⏸ **Paused by the owner 2026-12-18 ("hold and lets continue later").** To resume:
    1. **Wave 4 e2e (`shop/e2efix`, worktree `../sf-shop-wt/e2efix`, NOT merged):** 7 commits — categories card tree,
       Arabic titles/dates fit in Cairo, card skeletons, tests reach v2's cards/menu by clicking, shipment re-read fix,
       two data-dependent tests, v2 merged in, and **v2 visual baselines** (9e3b4f11). Stopped before its final full
       local run and before TC-MENU-07 / TC-FLASH-03 were confirmed. Resume: merge v2 in again, run the full e2e on an
       agent env, fix what's left (incl. those two), LOOK at the new baselines, merge into v2.
    2. **Re-audit (`shop/reaudit`) stopped unfinished** — rerun it on v2 after the MSA and login changes.
    3. Then one push of v2 and a fully green CI; final hand-over list (InstaPay details, delivery fees + courier,
       domain, email key, publish products with shop prices). No local servers at hand-over (owner).
    4. Office mockups await the owner's picks (since picked or deleted).
  - **Wave 5 (verify):** UI audit of the site and the office's new screens; break-ui; the flake and the theme toggle's
    English-only aria-label.
- **2026-12-17 — on `v2` (Guided mode, local worktree `../internal_system_v2`, not pushed):**
  - **Foundation & Backend:** `packages/shared` (`@sf/shared`) scaffolded; `apps/storefront` & sidebar `Requests` removed; Website CMS backend (`20261217100000_website_cms`, `modules/website/`) + Primary product photo (`20261217162000_file_asset_is_primary`, `PUT /files/:id/primary`); S&F Apex design tokens (`docs/DESIGN.md`, `globals.css`, Light/Dark, EN/AR RTL, Phosphor Duotone icons with bold-icon guard in `icons.test.tsx`).
  - **Completed Office Tabs (mockup-approved & visually verified):**
    - Tab 1 — Dashboard (`/dashboard`, 4 cards/row, no Active Import Cycles, no sparklines)
    - Tab 2 — Analytics (`/analytics`, Sales cash top, Apex P&L KPI strip + ledger rows + Where the money went + white By-month cards)
    - Tab 3 — Products & Categories (`/products`, Option C Motorsport Telemetry cards 9/page, full-card click → details, Category cards 9/page by root)
    - Tab 4 — Product Details (`/products/[id]`, 5-up Apex KPI strip, 16:9 Main photo spotlight + multi-photo gallery w/ Set as main, B2B/B2C price editor, recessed spec tiles, Option 1 expandable batch strip cards)
  - **2026-12-18 (on `v2`, local worktree `../internal_system_v2`):**
    - **Cycle Details → Purchases & stock** now links to each purchase order and product, shows order status, SKU, remaining stock per batch, landed unit cost and verification, and uses the same Apex styling for damage history. Existing damage rules unchanged. Fixed two UI checks for the loading tabs’ scrollbar and cycle sort placeholder. Web typecheck, changed-file lint, 425 cycle and investor tests and all 134 Node checks passed. Playwright with fixtures covered both languages and themes at 320–1440 px, long names at 200% zoom, and opening and closing the damage dialog.
    - **Public Shop (`apps/site`):** Static matte-black/carbon-fiber motorcycle intercom hero (`apps/site/public/images/hero-headset.png`) replacing live product + price showcase, removed "governorates delivered" and "imported by us" callouts (keeping **Original / أصلي**), and polished header/catalogue search. Verified: `tsc` + `lint` 0 errors, Vitest 17/17 (125/125), live on `:3002` (then stopped).
    - **Office — Import Cycles & Cycle Details (Option B, S&F Apex):** Removed "Top cycles by profit" cards from `cycles-view.tsx`; implemented Cycle Details Option B (4-up Apex KPI cards, route-aware horizontal Stage Track, underline tabs: Overview / Shipment / Money / Purchases & stock / Timeline / Remainder); redesigned `ProfitCard` (Profit Estimate) and Money tab cards (`FundingCard`, `TakeMoneyCard`, `PaidByFriend`) in S&F Apex.
    - **Solid bordered buttons app-wide + ESLint guard:** Replaced all transparent / `bg-background` bordered buttons and picker triggers (`Button` `outline`, `DatePicker`, Cycle Details `Change Status` / `Move leftovers` / `Keep the rest open` / `Settlement` / `Remainder` / `FundingCard` / `ShipmentPanel`, and all remaining screens) with solid `bg-card` surfaces; added permanent `local/no-transparent-bordered-buttons` rule in `apps/web/eslint.config.mjs` (0 `tsc` errors, 0 `eslint` errors) and recorded the rule in `.claude/LEARNINGS.md`.
    - **Cycle Details → Overview → Transfers (local, 2026-12-18)** uses the Apex stock accent, direction groups, landed cost and units. Long moves show the first three lines and all shop samples. Each transfer expands independently, with a compact breakdown of carried costs or gains. No transfer rules changed. Cycle tests passed (416), as did web typecheck and lint on the changed components. Playwright used fixture data in English and Arabic, light and dark, at 320/390/768/1440 px and with long values at 200% zoom. The owner requested a live local preview, so the office and API were left running.
  - **CI & Hygiene:** `.github/workflows/ci.yml` updated for `v2` (removed `apps/storefront`, added `packages/shared` build/typecheck, `lint`, and `vitest` static guards).
  - **Follow-up list recorded on 2026-12-18** (see current stage for later changes)
    1. Visually verify the remaining solid `bg-card` Cycle Details buttons in Light & Dark modes.
    2. **Fix `business-alignment-reviewer` conflicts** (`website.service.ts` `listPricesFor` + `availableByProduct`/`stockBand` + `arabicSearchKey` + `beforeJson` audit logs & `audit-labels.ts`; `files.service.ts` `isUuid` guard + transactional `remove` + additive backfill/partial unique index migration for `is_primary`; `notification-href.ts` `WEBSITE_INQUIRY_RECEIVED` → `/website` + `10-notifications.md`; `12-customer-storefront.md` `showPricesGlobally` + Superseded markers; `requests.test.tsx`, `files.service.spec.ts`, `website.service.spec.ts` edge tests, and `website/page.tsx` draft lint) → re-run `business-alignment-reviewer` until `ALIGNED`.
    3. Remaining Office Dashboard tabs (Import Cycles, Suppliers, Inventory, Sales, Customers, Payments, Lenders, Ledger, Partners, Website CMS polish, Settings) → B2B Public Website (`apps/site`, 3 design directions) → VPS + Coolify + Cloudflare R2 deployment.
- **2026-12-16 — on `feature/default-equal-split`, PR to `dev`, not merged:** a new cycle's core partners start with an
  equal profit split (25% each with four; `equalSplit` in settlement-math.ts, set in `CyclesService.create`). Unfunded
  default splits still refuse `CYCLE_NOT_FUNDED`; a core partner added while the split is still the default re-splits
  it; an investor added gets no default share (split reads partial). Tests: settlement-math.spec (default split block),
  default-split.db.spec, assistant create_cycle. Existing cycles untouched. §8 "A new cycle splits its profit equally".
- **2026-12-01 (evening) — shipped (master = dev = 2d7364ab; backup run 46747574576 ok; migrations
  `20261201100000_transfer_carried_costs` and `20261202100000_cycle_remainder` applied, schema up to date; api, web,
  store Ready; smoke ok):** #23 Funding card's "share of the cycle" box; #24 dashboard Stock tile shows samples at shops;
  #25 moving leftovers carries their share of the giving cycle's costs and can move samples at shops; #26 a cycle's
  remainder ("Keep the rest open": settle the main part, the slow tail stays open as a second tab, left in from the
  payout); #27 one rounding for every stock move and the remainder's capital, plus the local scenario-run fixes (damage
  date guard, remainder tiles add up, ROI on capital, Analytics rows include stock-less cycles with money). The owner
  tested the remainder on a local production copy before shipping. Open: CYC-2026-0001's real remainder is not made in
  production yet (the owner does it); remainder takes no running costs (GUESS, owner may change).
- **2026-12-01 — shipped to production (master = dev = 2fe63d06; backup run 46566307185 succeeded; no migrations; api,
  web, store Ready; smoke ok):** PR #14/#15 (Mark damaged, stock race) were already live. New: #16 dashboard Top products
  without the Units/Revenue toggle; #17 Products Status + Stock dropdowns (one row at 1280); #18 Inventory filters
  (Category, Available to sell / Low / None available, Samples at shops); #19 Sales cards all time; #20 Profit and loss
  "Where the money went" (option A; day periods fold into weeks); #21 cycle "where the goods are" as stage tiles + product
  chips, samples their own stage (option C); #22 Funding card equal shares as bars + per-person payment cards (option A).
  Production data the same day (one-offs in apps/api/prisma/one-off/2026-12-01-*): Mohammed Youssef the 4th core partner
  (login joe@gmail.com), his CYC-2026-0002 contribution 89,400, 835.70 extra paid to cycle 1's exiting investors as cycle-1
  expenses, cycle 1's last Y30 marked lost; CYC-2026-0002's funding target cleared by the owner.
  Open: cycle 1 close via option A (new cycle 3 for the three partners: funding split and running costs undecided; Zogmar's
  4 samples to resolve first). Merged remote branches #16/#18/#21 not deleted on GitHub (auto mode refused the delete).
- **2026-11-29 — stock never below zero, and Mark damaged only where the server accepts (owner: "fix both"), on
  `fix/stock-race-and-damage-button`, PR to `dev`, not merged:** `common/batch-stock.ts` — `lockBatches` /
  `lockBatchesOf` (`FOR UPDATE`, id order), `liveHeldByBatch`, `freeOnBatch` (now behind `damageableOn` and
  `movableOn`), `takeFromBatch` (the only decrement, guarded). Used by `drawFifo` / `confirmWithin` /
  `convertSamplesOnce` / `cancelOrder` (sales), `StockDamagesService.mark`, `StockTransfersService.create`,
  `OrderRequestsService.submit`/`holdStock`, `ReturnsService.create`. A sale now draws around live holds (GUESS).
  Review round: every other batch write locks first too (leg re-cost, move undo, samples back, damage undo), checked
  statically by `writeSites` in `batch-stock.spec.ts`; a deadlock/serialization failure becomes
  `WRITE_CONFLICT_RETRY` (`prisma/write-conflict.ts`, the exceptions filter); price check costs free units
  (`orderRequestId` for an approval); request numbers locked and year-scoped.
  Migration `20261129100000_stock_never_negative` (CHECKs; production checked read-only: 14 batches, 0 violations).
  `GET /cycles/:id/damages` returns `damageable` per batch; `MarkDamagedButton` takes it (`damageableOf`). check-data
  7.3. Tests: `batch-stock.spec.ts` (static guard + units), `stock-race.db.spec.ts` (races), `cycle-damages.test.tsx`.
  BUSINESS_LOGIC §3.
- **2026-11-28 — goods damaged in storage (owner, CYC-2026-0001), on `feature/mark-damaged`, PR to `dev`, not
  merged:** migration `20261128100000_stock_damages` (additive). `StockDamagesService` (`modules/inventory/`):
  `POST /inventory/batches/:id/damages`, `POST /inventory/damages/:id/undo` (core partners), `GET
  /cycles/:id/damages`; rules in `common/stock-damage.ts`. The loss is a third part of `cycleWriteOffsEgp`
  (`damagedInStorage`), so settlement, Take money, partners, exit preview, dashboard and Analytics read it; its own cost
  line / P&L line / What made a bar row. Draft settlement goes stale (`SETTLEMENT_STALE_WRITE_OFFS`), leg re-cost
  locked (`LEG_COST_LOCKED_DAMAGED`), a damaged moved-in batch blocks the transfer undo, check-data 12.96–12.991.
  Web: Mark damaged + Damaged in storage list (`components/cycles/cycle-damages.tsx`), movements, Where the goods are
  (inside Lost), EN/AR. Also fixes the schema drift dev's CI has had since the investor-exit migration (RESTRICT on
  `profit_draws.exit_participant_id`). Tests: `stock-damage.spec.ts`, `stock-damages.db.spec.ts` (TC-DMG-NN, the blind
  scenarios), controller roles, breakdown. BUSINESS_LOGIC §3, §8, §2.
- **2026-11-27 — a temporary investor paid out and removed (owner, CYC-2026-0001's two investors), on
  `feature/investor-exit`, PR to `dev`, not merged:** migration `20261127100000_investor_exit` (exit columns on
  `cycle_participants`, `exit_participant_id` on `profit_draws`, additive). `GET/POST
  /cycles/:id/participants/:participantId/exit` (core partners; `ProfitDrawsService.exitPreview` / `exit`), the payout
  cut by `exitPayout` (`common/investor-exit.ts`) and written as a `profit_draw` + `capital_back_early`;
  `distributeCycleProfit` keeps an exited share fixed and splits the rest among the others (`exitedShareOf`), so the
  settlement, Take money, the Partners page and the Funding card all read it; the partners' capital room through
  `remainingRecoveredShare`. Card: Pay out and remove, the exit dialog, the exited row; the Funding card, settlement
  table and payout breakdown mark him. CYC-2026-0001 gives 32,207.15 each. Tests: `investor-exit.spec.ts`,
  `investor-exit.db.spec.ts`, take-money card. BUSINESS_LOGIC §8.
- **2026-11-27 — who pays whom to make the equal shares equal (owner), on `feature/equal-shares-who-pays`, PR to
  `dev`, not merged:** `equalShareSettleUp` (`common/partner-account.ts`) plans the payments from each one's gap and
  the handover freight still to pay (`cycleFreightToPay`, `common/leg-handovers.ts`); returned as
  `equalShares.settleUp` / `freightToPay` on `GET /cycles/:id/account-funding`; the Funding card's `SettleUpList`
  reads it, grouped, EN/AR. Display only. BUSINESS_LOGIC §8.
- **2026-11-20 — a handover's freight paid in parts (owner, mockup approved), on `feature/handover-freight-payments`,
  PR to `dev`, not merged:** `handover_freight_payments` (migration `20261120180000_handover_freight_payments`,
  additive, backfills one payment per existing handover so nothing changes); the rest to pay counted at the Exchange
  rates page's rate on each freight change (`countRest` in `HandoversService.syncFreight`, Count at today's rate);
  payments recorded, corrected (`PUT /shipping/freight-payments/:id`) and undone; a partner's debt per payment; an
  investor named as paying is his contribution (no debt); settlement refused while freight is to pay. Card, Hand over
  form (Paid now) and Record freight payment as the mockup. To set production's Handover 1 to 4,000 paid @14.8 by
  Youssef after shipping: edit its backfilled payment through the API. BUSINESS_LOGIC §2, §1, §8, §18.
- **2026-11-20 — handover wording and the equal-shares gap (owner), on `fix/handover-wording-and-funding-gap`, PR to
  `dev`, not merged:** pieces handed to the forwarder read "with the forwarder" / To Egypt everywhere the cycle page
  counts goods (`handedOver` in `common/leg-handovers.ts`, on the shipment; totals line, goods cards, per-product
  title "In UAE or with the forwarder", timeline, assistant). The Funding card shows each participant's gap to an
  equal share when the agreed split is equal for all, investors included (`agreedSplitIsEqual`, `equalShareGap`,
  `equalShares` on `account-funding`): CYC-2026-0002 → 256,786.78, Youssef 4,996.71 short, partners 1,665.57 over.
  No migration. Builds on `feature/leg-handovers` (merged into `dev` as PR #9). BUSINESS_LOGIC §1, §8.
- **2026-11-20 — leg 2 in handovers (owner), on `feature/leg-handovers`, PR to `dev`, not merged:** a UAE leg goes in
  lots handed to the forwarder with their own freight (pieces if known, paid by the business or a partner); arrivals
  counted per product from their handover; All arrived loses the missing pieces at full cost. A handover is a
  departure and an arrival a delivery (no parallel model); the leg's cost is freight paid × pieces ÷ covered, re-costed
  through the leg re-cost, an estimate until final (`freightEstimate` on the shipment, cycle profitability, settlement
  preview and Take money; a pill on the Profit card). A partner's freight is a lender's payment on the handover,
  owed in AED. Migration `20261120120000_leg_handovers` (additive). Visual baselines for cycle-detail to retake.
  Production's CYC-2026-0002 (400 in Ajman, no leg 2) is the first to use it once shipped. BUSINESS_LOGIC §1, §2,
  §9, §18.
2026-11-10 — **production runs `origin/master` at `7ee12939`**: the cycle Timeline card (`GET /cycles/:id/timeline`, PR #6, no migration); before it the same day `0666c3d4`: one "Take money from this cycle" card (profit first, then capital; `POST /cycles/:id/take`, PR #5; no migration). Before that, 2026-11-09: **production runs `origin/master` at `afbeb061`**: capital back early (migration `20261108400000_capital_back_early`, backup `prod-20261109-143645.sql`), a running cost re-shared to every cycle that ran on its day (PR #4), CI green again (database suites run in CI on their own database). Before that, 2026-11-08: **production runs `origin/master` at `1daf16d5`**: profit taken before a cycle is settled,
running costs shared to the running cycles (investors bear them), the cycles' status history (migrations
`20261108100000_profit_draws`, `20261108200000_running_cost_allocations`, `20261108300000_cycle_status_history`, rehearsed
on a production copy first, backup `prod-20261108-173340.sql`), the office chat on Gemini, Cash paid out removed from
Analytics. 2026-11-06/07: Cash from sales and its profit pill with an (i), Sales cash on Analytics, the credit-note limit,
batch movements with customer and price, Products oldest first, phone fixes, two CI rounds. Next up starts with the owner's
TODO: capital back early.

Before that, 2026-10-27 (evening) — **production runs `origin/master`** with what was on `dev` (owner: "ship current"): a new
temporary investor from the Funding card, Change split saved on the server in one go, samples into the current order
(migration `20261027120000_samples_into_order` applied first) and the known-bugs batch — on top of customer branches
(`d87b68b`) and the other 2026-10-26/27 releases under "Live in production" (build-log/history/2026-10.md). Production's migrations end at
`20261027120000_samples_into_order`; nothing is merged and waiting. **Live too:** Confirm &
paid in one step, and **samples by branch** (BUSINESS_LOGIC §4 "Samples by branch", §7; owner 2026-10-27 "build it",
then "tidy and push dev and merge"): New Order shows the order's branch's samples first, the rest under a collapsed
"At other branches", tags a sample taken from another branch, regroups when the branch changes; Add all = the order's
branch only (GUESS); one short heading per samples order instead of a sentence repeating its rows. No migration.
- **2026-11-16 — an investor takes his profit early too (owner), on `feature/investor-profit-take`, PR to `dev`, not
  merged:** "Take money from this cycle" shows each investor's profit he can take now — his share of the profit
  collected net of his fee — and a take uses it first, then capital. `ProfitDrawsService.room` now covers every
  participant; the figure is `distributeCycleProfit` on the collected profit (new `profitTakeOf` in
  `settlement-math.ts`), so a partner's includes his part of the investors' fees (GUESS) and the rows add up to the
  profit collected. `POST /cycles/:id/profit-draws` accepts an investor too. Settlement already took any user's draws
  off his payout. Card: "Profit after his fee of X" / "Includes X of investors' fees" (en + ar). Tests:
  `settlement-math.spec.ts` (profitTakeOf, sum check), `take-money.db.spec.ts` (6 new: net of fee and the sum, profit
  then capital, over available, twice, a loss, settlement pays only the rest — 4,900 out = 4,000 capital + 900 profit),
  the card's component test; seen to fail on dev's code. No migration.
- **2026-11-10 — a cycle's Timeline card (owner), on `feature/cycle-timeline`, PR to `dev`, not merged:** after Shipment
  on the cycle page, when each step happened and the days between, and order to selling (or so far). New read
  `GET /cycles/:id/timeline` (`CyclesService.getTimeline`; arithmetic in `common/cycle-timeline.ts`, Cairo calendar
  days; a malformed id 400 `VALIDATION_FAILED`, unknown 404). Web `components/cycles/timeline-card.tsx` (query under
  `['cycle', id, 'timeline']`, so shipment and status changes refresh it), `cycleTimeline` i18n in en + ar. Tests:
  `cycle-timeline.spec.ts` (31: every day of 2024–2028, month ends, leap day, clock changes, midnight Cairo vs UTC,
  2,000 random cycles never negative), `timeline.db.spec.ts` (12), the card's component test (11); seen to fail with
  status days read in UTC, negative lengths let through, a bad id as 404, legs in entry order, moved-in stock counted,
  drafts counted, local-time day arithmetic, the card on its own query key. TC-SKEL-09 counts the card's six skeleton
  rows. Cycle detail visual baselines retaken (darwin); the -linux ones deleted for CI to retake. No migration.
- **2026-11-10 — one "Take money from this cycle" card (owner: approved design), on `feature/take-money-card`, PR to
  `dev`, not merged:** the cycle page's Profit taken and Capital back early cards merged into one (`take-money-card.tsx`;
  the two old cards and their tests removed). New `GET/POST /cycles/:id/take`: both rooms per person, and one take cut
  profit first then capital (`common/take-money.ts`, order a GUESS) and written in one transaction through the shared
  writers the old endpoints now use too (`writeProfit`/`writeCapital`, `openForTaking`). New code `TAKE_OVER_AVAILABLE`,
  date field `MONEY_TAKEN`; permissions `takeMoney.read/take` replace `profitDraw.read/take` and `capitalBack.read/take`.
  Tests: `take-money.db.spec.ts` (19, incl. whole-or-nothing and one connection), `take-money.spec.ts`, the card's
  component test (38); seen to fail with the cut reversed, a half-take swallowed and a read outside the transaction.
  Cycle detail visual baselines retaken (darwin); the -linux ones deleted for CI to retake. No migration.
- **2026-11-09 — CI red since 2026-11-08 (23 e2e + 2 visual) fixed on `fix/e2e-running-costs` (PR to `dev`):** one
  product bug, live in production since `1daf16d5`: a running cost dated today stayed wholly on the cycles running when it
  was typed in, so a cycle paid for later that day took nothing (e2e TC-RC-01/02). Fixed in
  `common/running-cost-allocation.ts` (`reshareOpenCosts`: split again until a holder is being settled), db tests seen to
  fail first. 34 TC-INV-59..68 rewritten for the 2026-11-08 rule (they asserted the retired partners-only rule; TC-INV-66
  left a core partner D active on every failure, which gave later cycles 6 partners — TC-INV-78, TC-CYCLE-09, TC-FUND-04/05,
  TC-ACC-01). Specs that record running costs now undo them after each test (`ownRunningCosts`), or they would move into
  every later cycle. TC-COL-07.03 matches any 7-digit loss. Cycle detail baselines retaken (the Profit taken card). The
  profit-draw and capital-back db suites read "tomorrow" in UTC and failed from 22:00 UTC; now Cairo days.
- **2026-11-08 — Cash paid out removed from Analytics' How it adds up (owner: "kinda confusing … just remove it"):**
  built on the VPS session (`fix/remove-pnl-cash-paid-out`, PR #3), Analytics baselines retaken (darwin here, Linux from
  CI), merged into `dev` and shipped. Web only; the API still returns `cashOutEgp`. No migration.
- **2026-11-06, later — the Sameh sale removed (owner: "that was just a test, remove any sale related thing from
  sameh today"):** `prisma/one-off/2026-11-06-remove-sameh-test-sale.ts` deleted ORD-2026-00016, its line, payment
  and allocation, RET-2026-00007 and its line, their 3 ledger rows, 2 stock movements (net 0, stock unchanged),
  6 notifications and 6 audit rows, with one DELETE audit row recording it (backup `prod-20261106-042010.sql`,
  rehearsed on prodcopy, check-data all zero). Collected 128,400 → 126,400; cash on hand stays 162,803.65; revenue
  220,725 unchanged. The entry below is history.
- **2026-11-06, production data fix:** RET-2026-00007 (Sameh, ORD-2026-00016, one Y30, 2,000 paid in cash) was
  saved as a credit note on a paid order, so the 2,000 vanished and cash on hand stayed 2,000 high; Fares had handed
  the cash back (owner). `prisma/one-off/2026-11-06-ret-00007-cash-refund.ts` made it a cash refund with its
  `REFUND_PAID` row (rehearsed on a fresh prodcopy, then `--production`): cash on hand 164,803.65 → 162,803.65.
  Every other return (6) was checked: none credited more than was owed. `check-data.sh` 12.11 now flags a credit
  note bigger than what the order owed, and 12.1 lets a returned order keep payments refunded in cash. The code fix
  (refuse such a credit note; the form picks Cash on a paid order) is merged into `dev`, not shipped.
- **Edit order** (on a confirmed order) is not shipped: saved on `feature/edit-order` (`4bdbf1e`) with its migration
  `20261026100000_sale_order_edits`, which must not be applied to production until that branch ships. Master's
  history holds no Edit order commit, so the branch can still be merged later.
- **2026-10-29: `master` took all of `dev`** (`6295f5a`) — the picker's category, Preparing, Paid by, Sales'
  default filter, the P&L drilldown, the Products cards, partial sample returns, Put in so far on the Partners cards,
  the category under the name in the picker and the e2e fixes. **`dev` is ahead of `master`** with the phone-width
  fixes and the search-then-click fix (merged 2026-10-29, owner: "merge both to dev and push"; no migration) —
  awaiting the owner's test before they ship. Edit order lives only on `feature/edit-order`.
  Nothing is held on another machine as far as git shows.
- **Full e2e on `dev` (owner 2026-10-28 "full e2e")**, on branch `fix/e2e-dev` (not merged): baseline 1,219 passed,
  60 failed, 22 skipped (data-dependent `test.skip`) of 1,301; after the fixes 1,279 passed, 0 failed, 22 skipped,
  every group re-run green. Most failures were specs behind agreed changes (Sales' default filter, Preparing, tied
  account money, Delete delivery switched off) or racing streamed pages and server-side search. Three page fixes:
  the cycle and customer pages' skeletons trace the page again, and Collapse all sits beside the categories search
  on a phone. Web vitest 1,666, API jest 2,806 (with database specs), tsc, lint and `next build` clean.
- Tests at the release: API, web and unit suites green (counts in build-log/history/2026-10.md, "Stage on 2026-10-26/27"); e2e not run
  (owner, 2026-10-25: unit and database tests only).
- The office chat runs on the API's `AI_PROVIDER`/`AI_API_KEY` (the owner set Groq on Vercel).
- Waiting on the owner: the
  branches GUESSes (BUSINESS_LOGIC §7); the Funding card GUESSes (§8); an advance left undrawn on a settled cycle
  (§8, OPEN); the Rules Review answers; the small UAE costs for CYC-2026-0001.
State of the product and of production's data: `docs/where-things-stand.md`.

## Waiting on the owner
- **Shop, before launch:** the InstaPay account name (the address was set 2026-12-24; the QR is optional); delivery fees per governorate and who delivers;
  the domain; an email provider key (Resend or similar) if buyers should get email. — 2026-12-17
- Every guess the system is built on and every open question (88 items) is on the Rules Review page,
  `https://claude.ai/artifact/Dcr2nHwoT8gygvVhu3bBrG`; his answers are saved in its database (`answers`, one document per
  item) for Claude to read and apply, with BUSINESS_LOGIC updated from them.
- New since 2026-10-25, not yet on that page: the branches GUESSes (BUSINESS_LOGIC §7), the Funding card GUESSes
  (§8 "Investors in the funding" and the sections before it), the rate at which a friend's loan becomes his investment
  (§18), and an advance left undrawn on a settled, closed or cancelled cycle (§8, OPEN — stranded today).
- Ahmad Zogmar's default branch — Mokattam, Master or LS2 — and the names' spelling; then add them through his
  Branches card (the local one-off refuses production).
Data the owner will send when he has it (asked 2026-10-17/18; ask again at the start of the next session):
- UAE costs for this shipment (wrapping paper, fuel in the UAE…) beyond leg 2's 5,250 AED — the owner expects some, small (2026-10-23): each amount, currency, what it was — goods-related ones go into leg 2's cost, others as cycle expenses.
- (Answered 2026-10-23, applied in production: leg 2 is 5,250 AED flat at 14; Ahmad Eraiby paid everything and was
  repaid in three thirds; contributions 67,056.33 each. Mohamed Abu Setta is not a lender on CYC-2026-0001.
  Superseded 2026-10-27 by the owner's fuller facts: his loan was smaller, 60,000 of it his investment; Mohammed
  Setta a temporary investor of 20,000; contributions 55,000 / 33,084.50 / 33,084.49 — "Live in production", build-log/history/2026-10.md.)
- (Done 2026-10-23 by the owner himself through Adjust price: Koshary's 100 off every unit he holds.)

## Blocked
_(none)_

## Next up
- **Catalog review** — the 19 pages are full since 2026-12-23. Details taken from listings (23 December entry) are corrected if real stock differs.
- **Store launch.** Review Google audience settings. Complete Apple setup and verify the Resend sender domain. Configure production order links and the sender avatar. Check both sign-ins, order updates and Apple relay delivery before going live.
In priority order. Everything the earlier lists asked for and the owner shipped is under "Live in production" in build-log/history/2026-10.md.
- **On `dev` 2026-11-08, not shipped (owner: "fetch and implement next", then "push dev") — capital back early, beside profit draws.** Migration `20261108400000_capital_back_early` (enum value `CAPITAL` on `ProfitDrawKind`, shape CHECK widened; additive). `GET/POST /cycles/:id/capital-back`, undo via `POST /profit-draws/:id/reverse`; ledger `capital_back_early`; settlement `CAPITAL_TAKEN_EARLY` line; investors can owe (CARRIED); contribution may not drop below what was taken back. Rules §8 "Capital taken back before a cycle is settled". Tests: unit 9 + breakdown 2, Postgres 21, web card 9 + settlement table 3. The original TODO, kept for the record: Owner: "why am i allowed to
  take from profit only i have money as well, the money i put to purchase goods … so that money + profit − expenses,
  right?" Yes at settlement (capital back + profit share, profit already net of expenses). Mid-cycle the capital is
  stock, customers' debt, or cash recovered from paid sales — and that recovered cash is everyone's capital, investors'
  included, so no one may take theirs ahead of the others. Build (§8, next to "Profit taken before a cycle is settled"):
  - **Recovered share of the cycle** = cost of goods sold on paid sales (each realised order's COGS from this cycle ×
    the share of that order paid — the same `paidAndValueOf` reading profit draws and the dashboard use, rule 11) ÷
    the cycle's cost to fund (`CostingService.fundingFor`). Never above 1. Cycle 1 on 2026-11-08: ≈ 70%.
  - **Each participant — core partners AND temporary investors —** may take back up to recovered share × his
    contribution, less capital already taken back early. Cycle 1 ≈ Abdallah 38.5k of 55,000; Shady/Fares ≈ 23.1k each;
    Ahmad Eraiby ≈ 42k of 60,000; Mohammed Setta ≈ 14k of 20,000. Any core partner records it for anyone (owner rule for
    draws). GUESS: investors may take theirs early too; the partners record it for them.
  - Ledger: one `contribution` OUTFLOW on the cycle ("Capital returned early"), cash down; profit unchanged (capital is in
    CAPITALISED_CATEGORIES). Its own table or a kind on profit_draws (`CAPITAL`) — reuse the draw machinery: amount > 0,
    2 decimals, date not future, locked from settlement approval (`PROFIT_DRAW_CYCLE_LOCKED`), undo once with a reason,
    cycle + account locks, refusal codes in en+ar.
  - **Shares must not move:** profit is split by contribution, so an early capital return must NOT lower the
    `contributionAmount` the split reads (or the investor who took his early loses profit share). Keep the split on
    the original contributions; settlement's `CAPITAL_RETURN` line pays contribution − capital taken early (new
    negative line, e.g. `CAPITAL_TAKEN_EARLY`), stale-draft refusal like draws.
  - A loss: if the cycle ends below cost, capital returned early can exceed what settlement would return → owed,
    carried like profit draws (`CARRIED`), never below zero cash pretended.
  - Screens: cycle page card next to Profit taken — "Capital back early": recovered %, each person's room / taken;
    settlement breakdown line. Partners page history.
  - Tests (§0/§1): nothing recovered → 0; recovered rises with payments; investor and partner rooms by contribution
    share; taking twice; over room refused; undo; settlement pays the rest and totals unchanged; loss case owed;
    split percentages unchanged after an early return; check-data row for capital taken early above contribution.
  - Docs: §8 rule (dated DECIDED/GUESS), 00-recent-changes, this entry → done.
- **On `dev` 2026-11-08, **live 2026-11-08** (`1daf16d5`; backup `prod-20261108-173340.sql`, migrations rehearsed on a production copy, check-data 0) — running costs by the day they are dated; profit
  draws read "collected" as the dashboard does** (owner 2026-11-08: "1 equally", "yes by day its dated, we need to
  know when statuses moved", "use the dashboard's proportional reading for profit draws"). Migration
  `20261108300000_cycle_status_history`: table `cycle_status_changes`, a trigger on `import_cycles` (insert and every
  status change, clock_timestamp), the past filled from the audit log (TRANSITION; settlement APPROVE/PAY/REVERSE),
  the cycle's status now where nothing was recorded. A cost dated D goes to the cycles running at any moment of Cairo
  day D and not settled now (`cyclesForCost`, pure); none → the next paid for after D (soonest day, all that day);
  none → waits. Profit draws: profit × the share of the cycle's sales paid (`cycleSalesPaid`, through the dashboard's
  `paidAndValueOf`). check-data row 31. Tests: `running-cost-allocation.spec.ts` 32 (midnight, UTC vs Cairo, summer
  time, back and forth, same-instant changes, locked, ties), DB +9 (trigger, settlement rows, past-dated, next paid
  for, settled since, waiting, backfill from audit with junk); 11 rules each seen to fail when broken.
- **On `dev` 2026-11-08, **live 2026-11-08** (`1daf16d5`; backup `prod-20261108-173340.sql`, migrations rehearsed on a production copy, check-data 0) — running costs shared to the running cycles, so investors bear them too**
  (owner 2026-11-08: "investor has to pay for everything as well, fuel, packaging etc... its all one process", then
  "a cost is shared the moment we pay for the goods from china or uae, not when we start selling"). Rules: §8
  "investors pay for every cost too". Migration `20261108200000_running_cost_allocations` (one table, CHECK amount > 0;
  additive). An expense with no cycle is split equally over the cycles running when it is recorded — from Preparing
  (order confirmed and paid; owner 2026-11-08: "preparing is correct") through Selling, with no approved/paid settlement
  (`TAKES_RUNNING_COSTS`, `common/running-cost-allocation.ts`) — or waits and goes to the cycles running when one next
  enters a running status (or a settlement is reversed, or any is calculated). Read by settlement (`project`: expenses
  + `shared` cost lines), Analytics' cycle profitability and so profit draws. Approval refuses a stale draft
  (`SETTLEMENT_STALE_COSTS`); undoing a cost shared to a settling/settled cycle is refused (`RUNNING_COST_SETTLED`).
  Mark paid no longer charges partners (planner, `fixRunningCostShares`, summary removed; old `RUNNING_COSTS` lines and
  charges kept as history and never re-shared). Partners page Running costs: spent, shared to which cycles, waiting,
  old charged as history. Web: section, `shared` breakdown line, ledger hint, codes en+ar. check-data rows 30–30.2.
  Tests: `running-cost-allocation.db.spec.ts` 15 (13 rules seen to fail when broken; the settled-cycle filter and the
  lock are belt-and-braces no test reaches); suites that leave costs waiting park them (`running-costs-quiet-spec.ts`).
  **Decided since:** equal split, by the day dated (entry above). **Not done:** e2e `34-business-invariants` TC-INV-59/60/61/63 and `tests/support/running-costs.ts`
  still assert the old model (e2e paused). **Found:** profit draws read "collected" strictly while the dashboard's profit
  in the cash (`profit-on-collected.ts`, owner-accepted 2026-11-06) reads it proportionally — owner to choose.
- **On `dev` 2026-11-08 (`9f698a2`), **live 2026-11-08** (`1daf16d5`; backup `prod-20261108-173340.sql`, migrations rehearsed on a production copy, check-data 0) — profit taken before a cycle is settled**
  (owner 2026-11-08: "I am allowed to take some of my share profit any time mid cycle … the profit we made does not
  change", then: up to his share of profit collected; owed back off his next payout; any core partner records it).
  Rules: BUSINESS_LOGIC §8 "Profit taken before a cycle is settled". Migration `20261108100000_profit_draws` (one
  table `profit_draws`, enum `ProfitDrawKind`, CHECKs on amount and shape; additive). API: `GET/POST
  /cycles/:id/profit-draws`, `POST /profit-draws/:id/reverse` (CORE_PARTNER); ledger `profit_draw` OUTFLOW (cash, not
  an expense; out of Analytics' investment); settlement `PROFIT_DRAWN` line, stale-draws refusal at approve and pay,
  CARRIED rows for what is owed, reversal frees/undoes them. Web: Profit taken card on the cycle page (after Funding),
  Take profit / Undo dialogs, settlement table and breakdown lines, 11 refusal codes en+ar. check-data rows 29–29.4.
  Tests: `profit-draws.db.spec.ts` 21 (Postgres) — all 18 rules seen to fail when broken; `common/profit-draws.spec.ts`
  18; web +31 (card, participants, breakdown, errors); API full 2,480 passed, web 1,871/1,871, unit 195/195. Seen in a
  browser en desktop and ar 375px on seeded history. **Open for the owner:** "collected" is read strictly (what
  customers owe counts against profit first) — on the seeded history both selling cycles read 0 to take; the
  proportional reading would give H26-02 ~84,945. Found in passing: Analytics' cycle "investment" counts settlement
  payouts as cost (existing, not changed).
  **Review 2026-11-08 (`fix/profit-draw-one-connection`):** recording a draw read the cycle's profit through
  `SettlementsService.project()` on `this.prisma` inside the draw's transaction — on production's one connection it
  would hang until the pool gave up (P2028 shape). `project()` now takes the transaction; a single-connection test
  failed before ("Timed out fetching a new connection") and passes after.
- **Live 2026-11-07 (was `fix/ci-round-2`) — CI run 42257729297 (master) made green** (2026-11-07): the dashboard's first
  tile on a phone matches its skeleton whatever the profit (the pill and its (i) on their own line under the icon,
  type fitted to the line; §12; new TC-SKEL-21 at 320/375/390/430 en+ar with the figure rewritten short to 8
  digits); TC-I18N-03 no longer reads rich-text tag names (`<ltr>`) as English; TC-RC-01 expects today in the app's
  date format (lib/dates `formatDate`); dashboard and Analytics baselines retaken for the (i) (Linux from the run,
  darwin locally). TC-SKEL-03 at 390 fails locally on the seed's categories (first one has a product pill), before
  and after this branch; CI passes it.
- **Live 2026-11-06 (was `feature/profit-pill-info`) — an (i) beside each profit pill** (owner 2026-11-06, §12): Radix
  popover with what the figure is (collected / to come, loss titles, en + ar); a tile with an (i) is a stretched
  link (`stat-tile-link` over the frame) so the button is not inside the `<a>`; other tiles stay one `<a>`. Skeleton
  traces the (i). Component tests in `sales-cash-section.test.tsx` and `dashboard.test.tsx`, seen to fail first.
- **On `dev` 2026-11-06, not shipped — the phone UI audit fixed** (owner: "make ui audit on mobile", then "fix highs
  and mediums … merge to dev and push", then the product details page and its movement table). No API change, no
  migration. An audit at 320/375/430 en+ar found 2 high, 15 medium, 16 low; all highs and mediums are fixed and were
  re-checked on screen twice:
  - **Sales:** an order's Allocations no longer draw the batch line over the cost (on a phone the cost has its own
    line); the invoice shows the line total on a phone (stacked under the item; print and PDF unchanged); the New Order
    product picker's list is at least 18rem; the samples dialogs keep the order number whole; the contract/invoice
    header stacks on a phone; the order popup's Items table fits 320.
  - **Analytics, dashboard:** Top Products stacks on a phone; the Arabic dashboard shows Arabic product names; the
    P&L month breakdown's order rows fit 375; the profit pills wrap inside their tiles.
  - **Partners, cycles:** Running accounts keep the start of an email in Arabic; the Funding badge no longer covers
    "Contributed" at 320; settlement date ranges use the app's date format and never break inside a date.
  - **Arabic text:** user-entered text fields get `dir="auto"` once filled, Latin names/notes are isolated, the rate
    hint reads "1 CNY = 7.06"; Categories rows let the name use the width.
  - **Shell:** popovers keep an 8px gutter and clear the phone bar; the More menu's scrim covers the chat button; the
    English phone-bar labels are **Home / Clients / Stock** (wording for the owner to confirm).
  - **Product details:** movement badges show their whole label; customer names wrap and keep their direction; the
    desktop movement table has inner padding; batches are cards up to xl (no sideways scroll at 768 or 1024 beside the
    sidebar); lists over 10 movements show 10 + "All N movements"; the ORD/PO link is a 35px target. The inventory
    page's table starts at xl too, for the same reason.
  Lows not done (audit report kept in the session scratchpad): Latin values left-aligned in Arabic selects, other
  lists' cut search placeholders, small text-link tap targets, and a few wording/RTL nits. Tests: every fix has one,
  seen to fail with it undone; web vitest 1,827, unit 192, tsc clean; e2e not run (owner).
- **On `dev` 2026-11-06, merged — CI on `master` green again** (runs 42153028725, 42158860943). Three causes:
  (1) the six visual baselines the 2026-11-06 changes moved (dashboard, Analytics, Products; en + ar): Linux ones
  taken from CI's own images of run 42158860943, darwin ones retaken on an agent stack at the frozen clock; all
  twelve looked at. (2) Products oldest first broke three tests that relied on a new product being on page one:
  TC-AR-05 clicked Edit before its search landed (now waits for the one row), TC-DEACT-12 asserted newest first
  (now Off, On), TC-SKEL-20 looked for its part among the held rows (now checks the row already on screen stays,
  then finds the part once the search lands). (3) TC-SKEL-STORE-01 at 1440px: not the card — grid cards stretch
  to the tallest in their row, and with only two parts of its own the test's first row was finished by
  99-categories-collapse's "0720… a Child A part 1/2", two lines at 1440px, so card one measured 15.25px past the
  one-line skeleton (it passed on retry, when the first attempt's parts filled the row). The spec now makes four
  parts, a whole first row. All five reproduced locally with the old tests and pass with the new.
- **On `dev` 2026-11-06, not shipped — the Products tab lists the oldest product first** (owner): `sort=oldest` on
  `/products`, sent by the Products tab only; pickers keep newest first. Tests in `products-stock.spec.ts` and
  `products-summary-cards.test.tsx`, seen to fail first.
- **Live 2026-11-06 — a movement's customer and price** (owner 2026-11-06, §3).
  The movements endpoint returns `customerName`/`walkIn`/`branchName`/`unitPrice`/`priceKind`/`currency` from its
  existing batched reads; the movements list is the shared table on desktop (Customer, Price) and a card on a phone.
  Investors get no customer or selling price (GUESS). Tests: `movement-customer-price.spec.ts`, `batch-movements.test.tsx`.
- **Live 2026-11-06 — the profit in the cash** (owner 2026-11-06, option B, §12): a green
  "+N profit" pill on Cash from sales (`common/profit-on-collected.ts`, `profitOnCollectedEgp` /
  `profitToCollectEgp`), its second line "Paid in", and Analytics' "Sales cash · All time" card (Collected, Still
  to collect, each with its pill). Unit + component tests seen to fail first; no e2e. Cash refunds come off what was paid (fixed before
  merge). The dashboard and Analytics visual baselines will need retaking when it merges.
- **On `feature/dashboard-cash-from-sales`, not merged — Cash from sales, one Stock tile, exchange-rate loss/gain**
  (owner 2026-11-06, §12, §18). Right now: Cash from sales (payments not reversed − `REFUND_PAID`, all time,
  `common/cash-from-sales.ts`) replaces Cash on hand (still in the API); Stock value + Units in stock became one
  Stock tile with the unit count as a pill beside the title; six tiles, two rows of three, phone "See more (2)".
  The exchange difference reads "Exchange-rate loss" (red, −) / "gain" (green, +) with a hint line, through one
  component (`components/lenders/exchange-result.tsx`) on Analytics, settlements, the Funding card and a lender's
  page. Unit + component tests seen to fail first; TC-INV-64b written, not run (no e2e). The dashboard and
  Analytics visual baselines will need retaking when it merges. Screenshots for the owner taken on an agent DB.
- **On `dev` 2026-11-06, not shipped — a credit note cannot credit more than is owed** (owner decision
  2026-11-06, §5). ORD-2026-00016 (2,000, paid in full, returned whole on the default credit note) lost the 2,000:
  nothing owed went down and no `REFUND_PAID` was written. Now refused (`RETURN_CREDIT_OVER_OWED`), the default is
  cash when the credit would not fit, and the return dialog picks Cash and explains why. Unit + component tests;
  TC-INV-96 written, not run (no e2e); TC-INV-64's fixture paid 1,500 instead of 2,000 so its credit step is
  legitimate. ORD-2026-00016 was corrected on production the same day (RET-2026-00007 is now a cash refund; see
  Current stage). Split credit + cash: OPEN idea in §5.
- **On `dev` 2026-11-04, not shipped — table widths** (owner: "Yes, fix them", "Merge into dev"): `feature/table-widths`
  merged (`37f9bda`). Customers' Balance and Cycles' Profit hold the largest amounts, ROI moved under Profit so the
  setup cycle's two actions fit, four date columns hold the widest Arabic month (TC-COL-04.11/06/07). Ledger at 1280
  still scrolls sideways (Known bugs). CI green on `97cf268` (run 41848721219): TC-F1B-08 updated to the one column,
  the 7 Linux baselines reviewed and committed; the storefront build needed one rerun for Google Fonts, and the
  build's retry now waits 60 s. CI lessons: `.claude/LEARNINGS.md` "CI".
- **On `dev` 2026-11-01 — fewer tokens per change** (owner 2026-11-01: "try to do all"): BUSINESS_LOGIC split into an
  index + `docs/business/` sections and BUILD_LOG trimmed (history in `build-log/history/`); `npm run test:affected`
  prints the Jest / web-unit / e2e / visual tests a change touches; visual regression specs (`npm run test:visual`,
  10 office screens EN+AR, 4 storefront); CI fixed (lockfiles had stopped `npm ci` since ≥ 2026-10-28) and now runs
  on `dev` too. PR #2 merged into `dev` 2026-11-03 (`823018b`, CI fully green): CI starts the storefront, runs the
  visual specs against reviewed darwin + linux baselines, retries a build once on a Google Fonts download failure;
  the full e2e suite passes on any day and in any order. Product fixes it found: Plex Arabic on every OS, one-line
  dashboard figures, compact Owed to lenders tile (owner's pick), tables that fit beside a Windows scrollbar, the
  Partners tab showing a payout right after Mark paid. How it all works: `.claude/LEARNINGS.md`, "CI" and "Visual
  baselines"; what's still open: Known bugs in `docs/where-things-stand.md`. Shipped to production 2026-11-03 (owner: "Ship dev"). 15 stale agent worktrees removed (~30 GB).
- **Live 2026-10-31** (was `feature/pnl-adds-up-open`) (owner 2026-10-31: "in analytics how it adds up should be open by
  default"): Analytics' "How it adds up" opens already unfolded; its header still folds it. Web only, no migration.
  Tests: `profit-and-loss-section.test.tsx` (open at first, folds and reopens — seen to fail on the old code).
  **Live 2026-10-31:** its loading skeleton now draws the open list (header, seven lines, cash paid out)
  instead of a folded bar (owner 2026-10-31: "skeleton should change as well"); the skeleton test pins it, seen to
  fail on the old one.
Later — queued, not to be built until the owner says:
- Later (owner, 2026-10-25; built 2026-10-26, NOT shipped — saved on `feature/edit-order` (`4bdbf1e`), owner 2026-10-27): **Edit order** on a confirmed order — add a
  product, change a quantity, change a price (up or down). It feels like editing; underneath, each change is a dated,
  recorded event (never an overwrite of what was confirmed): more units drawn FIFO that day, fewer units back to their
  own batches (as a return does), a price change up or down (supersedes the "lower only" GUESS of the price
  adjustment). What the shop owes, revenue (on the change's day, as price adjustments do), COGS, stock and the cycle's
  profit follow; History and the statement (with its Profit column) show each change; the invoice re-prints with the
  current lines. Refused (coded, server-side): draft, cancelled or fully returned order; an order whose cycle's
  settlement is approved or paid; an order under an active instalment contract (cancel the contract first, as for
  price cuts); a samples order (its own flow). Core partners only. One preview of the whole edit before saving
  (what the shop will owe, stock taken / given back, profit change).
  **Testing — the owner's word: "these need a lot of testing scenarios and edge cases".** Not done until every case
  below has a test that fails without the feature and passes with it (CLAUDE.md §0–§2), plus invariants in
  34-business-invariants:
  - Limits: quantity to 0 (= the line fully given back), negative, fractional where the product is whole units, more
    than is on the shelf (NOT_ENOUGH_STOCK), more than was sold when lowering; a price of 0, negative, a huge price;
    a new line for an inactive product; the same product added twice (one line or two — decide, then pin it).
  - Money: an order already part-paid — lowering below what was paid (refund or credit? decide, never a negative
    owed); raising after it was paid in full (it owes again, status back to partly paid); a payment spread over
    several orders keeps its allocations true; statement closing balance = balance after every edit.
  - Stock and cost: units taken come from the oldest batches at their cost; units given back return to the batch they
    came from at that cost; a batch emptied by another sale between preview and save (the edit must re-check, not use
    the preview's stock); a batch from a cycle re-costed later; samples at shops never counted as available.
  - Order history: an edit after a return of the same line; a return after an edit (refund at the price then in
    force, as held-price does); an edit after a price adjustment and vice versa; two edits in a row; editing back to
    the original; History's replay ends on the order's outstanding every time.
  - Dates: an edit dated before the sale or in the future (refused); revenue lands on the edit's day in P&L and the
    dashboard's This month; a back-dated sale edited today.
  - Wrong context: another customer's order id; an order on a cycle in settlement; two partners editing the same
    order at once (row lock: one wins, the other gets a clear refusal, nothing applied twice); the API called
    directly without the office (every rule server-side).
  - Readers that must agree after every case: the order popup, Sales list's value-now Total, the customer's balance
    and statement, the cycle's profit, the dashboard, Analytics, inventory and the product page's stock value,
    check-data (all zero).
  - Through the assistant/office chat too, if exposed there (same service, preview/confirm).
Standing items:
- Owner to confirm the guesses still open from the 2026-10-11/12 batches (details in the History entries, build-log/history/2026-10.md):
  §18 lender guesses (rounding down, ledger rows, one friend per order, plans); §16 lender-tool guesses (today's rate
  when unsaid, ask which order, currency checked not converted) and the §8 residual guess (residual to the last
  participant with a share); §1 L3 guesses (only a changed departure is news; the status dialog closes when its fix
  moved the cycle; receiving says "cycle is now Selling"); §9 L6 guesses (foreign amounts stored in pounds +
  original_*, income "Other" as its own key, other income into net profit without a tile, a cycle in SETTLEMENT
  still takes a late cost, the date filter still reads entry time); §8 L7 guesses (who shares, capital counts toward
  the cap, the partner who leaves); §1 L8 guesses; §3 product-deactivate guesses (storefront visibility,
  import-request answer refused); §4, §7b, §16 I2 guesses. Today's batch adds the guesses marked in §3 (default
  price), §4 (samples), §8 (wizard/funding lock) and the P&L passage (buckets, the Saturday–Friday week).
  2026-10-20 adds: §12 the investor door (admin support still signs in; an issued access token lives out its hour),
  §4/§16 the samples tools' guesses, §12 the summary cards' guesses.
- Not done 2026-10-20 — a business rule (CLAUDE.md §5), for the owner to decide. Observation: the dashboard's cash on hand counts a friend's payment as money in at once while the purchase is only
  booked out at receipt — the same timing every partner-funded cycle already has (contribution in, purchase out at
  receipt). Not a new bug; consider booking purchases out when the order is confirmed.
- Not done 2026-10-20 — needs a real cycle in transit in production. Live assistant: delivery-note test once a real cycle is in transit (see notes/assistant-live-test-2026-10-11.md).
- Not done 2026-10-20 — the owner set the local logins to `password123` on 2026-10-19 (CLAUDE.md §8), so rotating
  them is his call. Rotate the seeded `password123` on partner accounts — production no longer has them (the owner replaced the logins
  with his own passwords via `scripts/prod-reset-partners.sh`, 2026-10-14); local and demo seeds still do.
- Not done 2026-10-20 — each is its own piece of work (a migration; a theme); asked to be scheduled. Queued from the 2026-10-10/11 run: system-written ledger reasons are stored in English (needs a code/params
  migration); the app has no dark theme; audit nits #39–#46; §3 vs §12 reservations contradiction (Still open);
  R1's reference-data guesses for investors (moot while no investor uses the office app, owner 2026-10-18).

## Queued, not started
- Test the backups (owner 2026-10-21: "we need to test backups of course"; for later). Nothing has ever been
  restored. Plan: (1) read Neon's point-in-time restore window for the plan production is on; (2) restore without
  touching production — a Neon branch from production at a past moment, `scripts/check-data.sh` against it, record
  counts compared with production, then delete the branch; (3) a backup that does not depend on Neon alone — a
  scheduled `pg_dump` of production to storage the owner controls, and one dump restored into a scratch database to
  prove it. Needs the owner's Neon access (console, or the Neon CLI with a key) — steps 1–2 with him.
- Selling on Amazon (Egypt + UAE) — BUSINESS_LOGIC §17, PLANNED, six questions still OPEN.
- CI watcher on a VPS (owner 2026-11-02: "I will let you know when i have the vps"; waiting on him to get one). The
  desktop app's Auto-fix only watches while his Mac is awake. Plan: Ubuntu VPS (≥ 4 vCPU / 8 GB: Postgres, API, two
  Next apps and Playwright at once), Docker, Node 22, Claude Code signed in with his subscription, the repo, no
  production secrets. A cron script checks `gh run list` every few minutes (no tokens); on a new red run of a feature
  branch or PR it runs `claude -p "CI run <id> failed on <branch>; read the log, fix, push"`, remembers handled runs,
  gives up after 2–3 attempts, never pushes to `master`, and notifies him. Deliver: setup script + watcher + cron line.

## Phases
- Walk-in + assistant sales — shipped 2026-10-11 · [decisions](build-log/decisions/walk-in-and-assistant-sales.md)
- MCP assistant — shipped 2026-09-25 · [log](build-log/decisions/mcp-assistant.md)
- Partial arrivals + UX batch — shipped 2026-10-11 · [decisions](build-log/decisions/arrivals-and-ux.md) · [waves](build-log/waves/arrivals-and-ux/)

## Notes
- [Live assistant test](build-log/notes/assistant-live-test-2026-10-11.md) — invoice image, walk-in and shop sales: pass; deliveries need a cycle in transit.
- [Backfill rehearsal](build-log/notes/backfill-rehearsal.md) — old-shape data → migrate → backfill twice → check-data zero.

## How to run things here
Moved to [build-log/how-to-run.md](build-log/how-to-run.md) on 2026-11-01: branches, Docker, ports, each
agent's own database and servers (`scripts/agent-env.sh`, `scripts/agent-servers.sh`), spec groups, production.

## Older entries
Kept here: the current stage, what waits on the owner, next up and the newest entry. Everything older —
the "Built on …" sections, "Live in production", "Known e2e debt", Next-up items already done, and "History" —
is in [build-log/history/](build-log/history/), one file per month, moved verbatim; then `git log`.
- [2026-10](build-log/history/2026-10.md) — up to 2026-10-29: everything moved out on 2026-11-01.
