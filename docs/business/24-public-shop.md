> Part of the [business rules](../BUSINESS_LOGIC.md) — the index there lists every section. Written 2026-12-17.

## 24. The public shop (B2C)

Riders across Egypt buy S&F's products on the public site (`apps/site`), at the **B2C (retail) price**, and the order
becomes a real sale in the office. The plan, with every question asked, is `docs/specs/2026-12-17-b2c-shop-plan.md`;
the contract both sides import is `packages/shared/src/shop.ts`. Built on branch `shop/backend` (2026-12-17), not merged.

**DECIDED** below is the owner's word (2026-12-17: "this website is a b2c shop"; "pay through instapay … we get a
notification in dashboard then we can approve that money is received and changed status so the client gets whatsapp
message or email"; "and a cash on delivery of course"; and "go" — every GUESS in the plan stands). Everything else is
**GUESS**: the agent's pick, standing until the owner says otherwise.

### Finding products

- The homepage has one search field, in the desktop header or above the mobile hero. After 300 ms without typing, the shop asks the server for up to six matches. Enter runs the search immediately. The page stays in place.
- Each dropdown row shows the saved photo or “No photo”, the product name and retail price. Tap or click a row to open its details. Keyboard users can move through rows with the arrow keys and press Enter to open a product. Escape or a click outside closes the dropdown.
- The server matches English names, Arabic names and SKUs. It applies the same listing rules as the catalogue and handles filtering, sorting and pagination.
- On catalogue and category pages, typing updates the grid and returns to page one while keeping the chosen category and sort. The compact sort menu offers featured, newest, lowest price first and highest price first.

- **DECIDED 2026-12-24** (owner, on the audit's list: "do them"): in the shop's own order (featured), what can be bought
  comes before what is sold out, even before a starred product. A sort the buyer picks (price, newest) is left alone.
- **DECIDED 2026-12-27** (owner: "make it follow stars first"): the home page's **Best sellers** shows six: the starred
  products first, then what sold most. Sold means units on confirmed sales, to shops and to riders, less what came back,
  as in Analytics (§3). GUESS: a starred product stays at the front while sold out (take the star off to move it); among the
  rest, what can be bought comes before what is sold out. The count is never sent to the store.
- **DECIDED 2026-12-24** ("Similar products on the product page: need"): under a product, up to four others that can be
  ordered now, its own category first, then the rest of the shop. Never a sold-out one; none to show, no heading.
- The chosen category is scrolled into view when its page opens, and the list fades only at an edge that hides
  something (2026-12-24).

### Home banners

- Up to eight, set by a core partner in Website CMS. Each opens a product or a category, with its own picture and titles.
- **DECIDED 2026-12-24** (owner: "i can delete banner manually and make as much banners as i need"): the partner manages
  banners. The shop never marks or hides one because its product sold out.
- **DECIDED 2026-12-24** (owner picked "A" from pictures): on a phone the home page shows every banner in one row that
  swipes, in the partner's order, then the best sellers, then the categories. On a computer the order did not change.
- A banner whose product is not listed is hidden. **DECIDED 2026-12-22** (owner: "push the 4 banners that we had"): a
  category's banner always shows; while the category lists nothing it opens all products, and its own page once it does.
- **Categories — DECIDED 2026-12-22** (owner: "I need to control what category shows in store, and also automatically show
  the category of a published product"). A category appears by itself once one of its products is listed (active,
  published, with a price) and leaves with the last one. Website CMS → Products has a switch per category, on by
  default; off keeps it out of the shop's categories, its page and the sitemap. **GUESS:** its products stay on sale,
  without naming the category. A published product with no price says so on its card.
- **The category cards — DECIDED 2026-12-25** (owner: "i dont like the categories cards in store its small and not cool",
  then picked "A", Big product, from pictures). Red and light grey panels in turn, the name big, a product coming out of
  the top. On a phone they are one row that swipes, with part of the next one showing (owner, the same day: "in mobile
  i think we should have categories slider not vertical cards"). On a computer there are three to a row, or four when there are four, and what is left shares the last row.
  - The picture is automatic: the main photo of the category's first product in the shop's own order (sold out last,
    starred first). It changes by itself when that product sells out. Nobody uploads a category picture.
  - **A cut-out picture on every card — DECIDED 2026-12-26** (owner: "i like category designs for headsets and basg i dont
    like screws also I want for all the rest categories"; screws had an icon). When the first product has no photo with the
    background taken off, the card has our own picture of that kind of thing: headset, bag, screws, phone holder, brake
    pads, brake disc, oil filters, exhaust, full-face helmet, helmet, charger. The kind is told from the category's name in
    English or Arabic and its address. The pictures are drawn by us (`apps/site/scripts/category-art`) or are our own
    product photos; none is of another maker's product. No card shows an icon any more.
  - **GUESS:** Screws always has our picture, also when its products have photos: they are photos of a closed box. A kind
    nobody has drawn (gloves, say) has its product's photo as a print, or our picture of a sprocket when there is none.
  - **GUESS:** a first product with no photo is passed over for the next one that has one.
  - **GUESS:** only a photo whose background was taken off comes out of the top. The API looks inside the photo to tell,
    and to leave out the empty space around the product, so every product is shown equally big. If the photo store does not answer within 2
    seconds, the card has our own picture until the next time.
  - **GUESS:** a name is as big as fits on one line. A long one gets smaller, then goes on to up to four lines and the
    card grows. The number of products is no longer on the card. Section headings on a computer are straight, as on a
    phone, on the home page and under a product.

### Product details and preview

- Core partners edit bilingual summaries, full descriptions, features, ordered specifications, compatibility, installation and box contents. The readiness checklist guides editing and does not control publication.
- The first three saved specifications are highlights. The full table uses the saved order. Omit unverified specifications and hide empty sections. Existing products retain their descriptions. Missing Arabic details fall back to English.
- The product page shows every picture in the office's order (it stopped at 12, silently, until 2026-12-23). The small ones sit in one row that slides once there are more than 4 on a phone or 6 on a computer, with a line and a count under it ("3 / 20"); a swipe on the big picture goes to the next or the one before, following the language's direction, and a computer has two arrows (owner: "lets see it as slide"). The first is the product photo on the stage. Every later one is shown large and uncropped, because detail pictures carry words: edge to edge and square on a phone, a framed card in a slightly shorter stage on a computer (owner 2026-12-23). Detail pictures are our own: our photo, facts already on the page, Arabic and English together (2026-12-23).
- **On a phone the stage has its full, square height from the first picture on** (2026-12-24, the phone audit, point 9), so the row of small ones never moves when another picture opens.
- **The pictures open full screen (2026-12-24, the phone audit).** A tap or click on the big one shows it at its largest size: swipe or arrows to the next (following the language's direction), pinch or double tap to zoom, drag to look around. Close, Escape or the phone's Back closes it, back on the picture last seen. GUESS: zoom goes up to 4 times, a double tap to 2.5.
- Store preview uses the same product layout as the shop. Draft text stays in the browser until Save. Gallery changes take effect immediately. Preview cannot add to cart or start checkout. The normal listing and ordering rules still apply.

### Mobile catalogue and order tracking

- **DECIDED 2026-12-23** (owner: "store default should be dark"): the shop opens dark, whatever the phone or computer is
  set to. A buyer who picks white with the switch keeps white. It opened white from 2026-12-22 until then. The admin
  still opens white.
  The choice holds through a change of language, another tab and coming back from another site, and the button works from
  the first moment it is seen (2026-12-24: the owner was stuck on dark).

- On screens below 900 px the Shop tab shows the current category, search, a scrollable category list, the server’s result count and the sort menu. Clearing a search keeps the selected category. Shoppers can return to all products from an empty category or cart.
- The Orders tab asks for the order number and the phone used at checkout. Following an order link supplies the number. The same tab can reuse a previously verified phone for that order during the session.
- **The last orders are kept on the device (2026-12-24; the owner approved the fix, the details are GUESS).** Paying by
  InstaPay means leaving the page, and a guest who closed it had lost the number. The browser now keeps the last 3
  orders placed on it for 30 days. Track lists them ("Your last order SF-…, Continue") and the empty cart offers the
  last one. One a guest placed here keeps its phone too and opens at once (2026-12-27); a shopper's, or one only opened
  here, asks for the phone when the tab does not know it. GUESS: signing out forgets them, so the next person on a
  shared device is not shown them.
  An order placed elsewhere is added once it is opened here with the right mobile (2026-12-24, owner asked to have it back
  in the browser from their history, which no browser lets a site read), by the day it was placed, so an old one does not
  become "your last order".
- **A guest's details are kept on their device (DECIDED 2026-12-27, owner: "why dont we save the address and info as
  well").** Once an order is placed without signing in, the browser keeps its name, phone, governorate, city, address,
  notes, email and pin, and the next checkout opens filled in, saying so: "From your last order on this
  device. Forget them". What the buyer types wins over it; the pin is asked about again before it is sent. Only the
  last order's, only what the shop accepted, only on that device, and never a signed-in shopper's: theirs come with the
  account. GUESS: 180 days, then it is taken off; "Forget them" and signing out take it off at once, with the phones of
  the last orders. The Privacy page says it.
- **One cart for every tab (2026-12-27).** A headset added in one tab was lost when a bag was added in another. A change
  made in one shows in the others, every change starts from the cart as it is now, and an order placed in one tab
  empties them all, so it is not placed twice.
- **Finding the place on the delivery map (2026-12-24, owner: "there should be a searchbar for user to search for his
  place").** The map opens on the governorate the buyer chose, and they can search it by area, street or building. The pin
  stays optional and must still be confirmed. GUESS: only a building takes the pin; an area or a street moves the map and
  asks the buyer to tap their building, and removes a pin set elsewhere, so nobody confirms the middle of a district. When
  the search does not answer, the map works without it. What is typed goes to a free public search over OpenStreetMap,
  from the buyer's own browser, without their name or phone.
- **"Use my location" always answers (2026-12-27, owner: "there must be some sort of feedback").** A location that is blocked, late or
  missing is said right under the button; a blocked one with the steps for that phone, since a browser asks only once.
- **No "Save my order on WhatsApp" (REMOVED 2026-12-25, owner: "sends to our number its not logical, remove it sense we
  already send a message to his whatsapp").** It was built on 2026-12-24 for a guest with no email on another phone. What
  is left for them: the phone they ordered from keeps its orders, and the messages we send them carry the number.
- **Checkout on a phone, after the audit (2026-12-24; the owner approved the points, the details are GUESS).**
  - Delivery, Payment and Review are stops of the phone's Back button, and a refresh stays on its step. A refresh or
    Forward never opens a step whose details before it are not right. Neither ever sends an order.
  - What was typed, how they pay and a confirmed pin stay in that browser tab until the order is placed: through Back,
    another page, the other language and a refresh. Never on the device. It belongs to the signed-in session or to the
    guest: signing out clears it, and what a guest typed is not carried into an account they then sign in to. Over saved
    details, only the fields the buyer changed win. A pin confirmed over saved details is asked about again when those
    changed on another device since. Agreeing to a new total is never remembered.
  - Why an order was refused, or cannot go on (sold out, no way to pay for this total, prices did not load), is said right
    above the button and read out. It goes once the buyer changes what it was about.
  - When nobody can order (the shop is closed, or has no way to pay or no delivery fees), the page says so first and the
    form is left out, on a computer too. The cart stays, with the way back to the products and WhatsApp.
- **The phone's checkout layout (DECIDED 2026-12-24, owner: "A for all go"; the details are GUESS).** Below 900 px only.
  - The shop's header, tabs and (since 2026-12-27) footer give way to one line at the top: back (one step, and from the first step to the cart), the
    step and "Step 1 of 3", and the logo. Language and theme are not offered there. An empty cart or a closed shop keeps
    the header and the tabs.
  - The cart is a card with the products, quantities and totals. **DECIDED 2027-01-01** (owner: "it should be open by
    default"): it is open on the step the buyer arrives at, and they can fold it to one line with the subtotal. GUESS: on the
    payment step that follows it starts as one line, so the ways to pay stay on the first screen. Folded, it opens by itself
    when something is sold out or a price changed. The totals are also on the last step, before the order is placed.
  - The note and a guest's optional e-mail are one line each until tapped; one holding text or a mistake is open.
  - A signed-in buyer whose details are complete (kept in their account, or from their last order), for a governorate we
    deliver to, starts at the payment with those details shown and a Change link; anything missing or wrong, and they start at
    the delivery details. Back from there is the cart. The pin that came with them is asked about there and sent only once
    confirmed.
- **A pin that is not confirmed is said, every time (DECIDED 2027-01-01,** owner: "there was no feedback that told me that i
  kept pressing continue without knowing what was the issue"**).** Pressing Continue, or Save in the account's address,
  shows "Confirm or remove the pin to continue." beside that button, marks the map's card in red and moves to Confirm pin.
  It goes once the pin is confirmed or taken off. Before the first press nothing is said.
- Browser storage that is blocked, full or holds rubbish never stops a page or an order: what cannot be stored is kept
  until the page is closed.
- The receipt separates order placement from payment or confirmation. A cash order starts with “Order received” and waits for the buyer to confirm it from our WhatsApp message. InstaPay buyers see the transfer details and deadline until proof is submitted. The receipt shows the current status, total, next steps and newest history entry first. Final orders no longer offer a status refresh. On a phone only the step the order is at is named under the bars, and a delivered order's bars and dots are green (GUESS, 2026-12-24).

### Reaching the shop, and its pages

- **DECIDED 2026-12-24** ("we need to add Phone, email to the store"; "Links to their social pages: ok … dynamic from
  admin panel"): Website CMS → Site settings holds WhatsApp, a phone number, an email, and a link each for Facebook,
  Instagram, TikTok and YouTube. The footer shows those that are set, and nothing for an empty one; WhatsApp, phone and
  email also stand under every information page. A link must be a page on that network (`SOCIAL_LINK_INVALID`), the email
  a complete address (`CONTACT_EMAIL_INVALID`).
- **The footer — DECIDED 2026-12-25** ("maybe footer should look better with our logo as well", then "footer A … finish and
  ship"): the logo, one sentence on who we are, WhatsApp and phone as buttons, the email and the social pages, then Shop,
  Track order, Delivery & returns, About us, Terms and Privacy, and the ways to pay that are switched on. GUESS, for the
  owner to check: the sentence itself, "We import motorcycle parts and gear ourselves, and deliver them across Egypt."
  («نستورد قطع الدراجات النارية وإكسسواراتها بأنفسنا، ونوصّلها إلى جميع محافظات مصر.»), a shorter form of the About page,
  and that the address from Site settings stays, as a quiet line under it.
- **The four tiles, "why buy from us" — DECIDED 2026-12-25** ("also need redesign for this 4 cards ok", then "Cards C"):
  Original, Delivery, InstaPay or cash, Ask us. They say only what the settings say; the details are GUESS:
  - The days are `SHOP_DELIVERY_DAYS`, and only while both Cairo and somewhere else have a delivery fee. Otherwise the tile
    says "To your door".
  - The payment tile names the methods that are on ("Cash, on delivery" or "InstaPay, pay by transfer" when only one is),
    and is left out when none is.
  - "Ask us" opens WhatsApp on the office's number. With no number it opens the About page, which lists the phone and the
    email; with none of the three it is left out.
- **DECIDED 2026-12-24:** About, Delivery & returns, Terms and Privacy have full texts in both languages, seeded and
  edited in the CMS. In a page, an empty line parts blocks, a short first line over more lines is a heading, and lines
  starting with "-" are a list. "Delivery & returns page" («صفحة التوصيل والإرجاع») written in one becomes a link to it,
  when it has a text and is not the page being read (2026-12-24). Everything else typed is shown as plain text.
- **Delivery time — DECIDED 2026-12-24** ("1 to 3 days in Cairo, 3 to 7 elsewhere"): `SHOP_DELIVERY_DAYS`, shown on the
  home page and at checkout (it was on the product page too until 2026-12-26). "Cairo" is the governorate; Giza counts as elsewhere (GUESS).
  The days count from the order's confirmation (GUESS).
- **Delivery is said at checkout only — DECIDED 2026-12-26** ("dont put delivery tab in the product details page in the
  store, delivery only shown at checkout"): a product page has no Delivery tab, no fee, no days and no free delivery. Under
  the price it says only that delivery is added at checkout (GUESS: kept, so that the total surprises nobody). With one
  thing to read, the page has no tabs. The days stay on the home page's Delivery tile, which the owner picked, and on
  Delivery & returns. A fee of 0 is a fee like any other: at checkout it is 0.00, never called free. An order's own page
  writes “Free” beside a delivery that cost nothing, whatever the reason.
- **Free delivery — off since 2026-12-24.** Superseded the same day: it was from 4,000 EGP of goods (see "Placing an
  order").
- **Warranty and returns — DECIDED 2026-12-26** ("we need to add a one month warranty", "you can test it at door so 14 days
  return is not logical remove it"): every product has a one-month warranty against manufacturing defects («عيوب الصناعة»),
  and the buyer tries it while the courier is there. The 14 days to send an item back are gone from the page and the product.
  - GUESS, for the owner to check: the month runs from the day it is received; it covers every product, screws and bags too;
    we choose nothing for the buyer in advance (repair, replace or money back) and pay the delivery; a fall, too much water
    and taking it apart are not covered. At the door: damaged, not working, wrong or incomplete goes back with the courier
    and is not paid for. The courier has to agree to wait while the box is opened, and none is chosen yet.
  - Money back by InstaPay within 7 days of getting it back; the first delivery fee only when the mistake was ours (GUESS
    2026-12-24).
  - **OPEN, before the shop opens: the law.** Read 2026-12-26 on a third party's copy of Law 181 of 2018, not by a lawyer:
    somebody who buys online may send the item back within 14 days without a reason (article 40), paying the return
    delivery; a term that takes this away is void (28); the seller must say the withdrawal rules before the sale (37); a
    faulty item, 30 days (21); some durable goods, two years' warranty, on a list we have not seen (22). So the page does
    not say that there is no return, and the Terms still say that nothing takes away what the law gives.

### Being found on Google (2026-12-27)

Owner 2026-12-27: "do we have amazing seo with all best practices and conventions to be at the top and all tips and tricks?
and tests as well?" and "Fix all, I need all best things for SEO". That it is done is **DECIDED**; how is GUESS, from Google's
own pages (Search Central and the Merchant Center product data specification), read 2026-12-27.

- **The site map** (`/sitemap.xml`) is made when it is asked for: every page, every category with a product in it, every
  product with its photos, in both languages. When the API does not answer it fails, so a search engine keeps the list it has;
  it never shows a shop without products. It names no date of change, since the shop does not keep one for a product; only a guide has one.
- **What a result says.** Every public page has its own title (up to 60 letters) and description (up to 155), in both
  languages: `lib/search-text.ts`, words in the `search` part of the messages. A product is its name and what it is for; its
  description is the owner's, completed from its specifications, the ways to pay and the warranty when it is short. A category
  is told by its name and the products on that page, so a new one needs nothing written. Never a price, a number of pieces or
  free delivery; the ways to pay and "every governorate" only while the settings say so. A name is never cut: the shop's name
  goes first. The shop's name there is "S&F Moto".
- **«موتوسيكل» and «موتسيكل» — DECIDED 2026-12-27** (owner: "موتوسيكل and موتسيكل as well"): riders type these, so the Arabic
  titles and descriptions that search engines show may say them, and only there. Everything a buyer reads on a page, in an
  email or on WhatsApp stays «دراجة نارية». `msa-words.test.ts` lets just these two spellings through in just that part of the
  messages. GUESS: «موتوسيكل» in titles, «موتسيكل» in the descriptions of the home page and the categories, never both in one
  text.
- **Addresses.** Each page names itself, its other language, and the English one for everybody else (Arabic until 2026-12-28). A later page of a list is a
  page of its own; a sort is the same page in another order; a search is kept out (`noindex, follow`); a page after the last
  goes to the last. A category with nothing in it is kept out until its first product.
  One page has one address: without a language, in capitals or with a last slash it leads to the right one for good (308); an
  order's number keeps its capitals. What is not there answers 404 in its language.
- **When the API does not answer, the pages answer 500**, not a page saying "the shop did not answer" with a 200, which a
  search engine would take for the shop's words. The home page and the lists keep the last good copy meanwhile.
- **`robots.txt` closes only the sign-in's own addresses.** The cart, checkout, account and an order's page say `noindex`
  themselves, and that is read only by a search engine that is let in.
- **One heading on a product page**: its name, the same element on a phone and a desktop. It was there twice. On a
  phone the word above it leads to its category, as the trail does on a desktop (GUESS), so each product and its category
  lead to each other on both.
- **A shared link has a picture** (WhatsApp, Facebook): a product its own first photo, every other page a card in its language
  with the shop's logo (`scripts/share-cards.mjs`). A category's is of its kind of thing, the same kinds as its picture in the
  shop, so a new one has it too; so has a product without a photo.
- **What the pages say in a search engine's own words** (structured data, `lib/structured-data.ts`): a product with its price,
  whether it can be bought, its condition and its specifications; the shop with its logo, phone, email and social pages, only
  those that are set; the trail to a page; the products on a list.
  - The maker of a product is named only when its own specifications have a row "Brand" («الماركة»); it was "S&F" on every one
    before, though most are other makers'. To have it shown, the office adds that row.
  - Delivery, GUESS: Google reads no Egyptian governorates and shows the lowest of several prices, so it is told one thing for
    the country: the highest fee and 1 to 7 days, on Delivery & returns, and products point to it. Only while all 27
    governorates are delivered to and a fee is set; a fee of 0 is not free delivery. Free from an amount is said only while
    that is switched on. The product page itself still says nothing about delivery (owner 2026-12-26).
  - **The return policy is left out** until a lawyer has read the rule (see the open point above). Google would like it; saying
    a wrong one is worse. No reviews or ratings either: the shop has none.
- **A product file for Google's shopping pages** (`/feeds/products-ar.xml`, `/feeds/products-en.xml`; `lib/product-feed.ts`),
  for the free listings of Google Merchant Center, asked for by the coordinator of this work the same day. Made when it is
  asked for, from the same figures as the pages: our product code, what the shop says about it, its photos, whether it can be
  bought, its price, its maker only from a "Brand" row. The Arabic one may say «موتوسيكل», as the results do. It answers 503,
  never an empty or half file, when the API does not answer, when nothing can be listed and during maintenance: Google takes
  off what a file leaves out. GUESS: a product without a photo is left out, since Google takes none; "Only a few left" is in
  stock; delivery is the highest fee, as above, and only while the fees are really on. No page leads to it.
- **Guides** (`/guides`, five to begin with; texts approved 2026-12-27, in `apps/site/src/content/guides.ts`): what riders ask
  before they buy, in both languages: choosing a helmet headset, comparing four of them, fitting one, what IPX6 and IP67 mean,
  choosing a leg bag. No prices, and nothing about what is in stock. Under a guide stand up to four products of its category
  that can be ordered today, then the other guides; under a category's products, "Not sure which one? Read: …". They are in the
  footer and the site map. A new one is an entry in that file and one run of `scripts/share-cards.mjs`.
  - A guide says the day its words last changed, and that day is changed only with the words. A search engine reads the shop as
    its writer.
  - GUESS: the section is called «أدلة ونصائح» / "Guides"; a guide whose category does not exist shows no products. An Arabic
    guide has a second title and description for search engines alone where «موتوسيكل» is natural (`searchAr`); the guide itself
    says «دراجة نارية».
- **Speed**, measured 2026-12-27 on a phone's screen, slow 4G and a slow processor: the largest thing on screen shows after
  1.2 s on the home page, 1.0 s on a category and 1.2 s on a product (Google asks for 2.5), and nothing moves while it loads
  (the home page's search box used to push the page down: 0.050, now 0.001; Google asks for 0.1). The scripts are 318 KB
  there. The largest part that is not needed is 93 KB of the library that checks forms (zod), which comes with any constant
  read from `packages/shared`; splitting that package would remove it. Not done here.

### The cart

From the phone audit (2026-12-24); the details are GUESS.

- Removing a product offers **Undo** for 6 seconds: it comes back at its place with its quantity. Only the last one
  removed can be undone. Coming back never promises stock: a product sold out meanwhile returns as sold out.
- The heading counts pieces, like the badge. On a phone the bar at the bottom shows the subtotal beside the button.
- With a sold-out product in it, the cart's button says "Remove the sold-out item" and brings that product into view. It
  removes nothing by itself.
- At the limit of 10 of one product, adding more says so and nothing turns green "Added".

### What can be bought

- **DECIDED:** a product is on the shop when it is **active**, **published** on the website, and has a **price**: the
  retail (B2C) price the office set, else its default price, landed cost + 20% (§3). **Owner 2026-12-23**, replacing the
  guess that a default was not a shop price: "for each product there is one right ? it should be like that too". A
  product never received has no landed cost, so no default, and is not listed; nor is one whose retail price is set at 0.
  One definition (`shopPrices` in `modules/shop/shop-catalogue.service.ts`): the catalogue lists by it and checkout
  refuses by it (`PRODUCT_UNAVAILABLE`, never a 500). The shop never says a price is a default: "landed + 20%" would hand
  the public the landed cost.
- A default follows the landed cost of what is on the shelf, so it can move when stock arrives or sells. Setting a retail
  price fixes it.
- **DECIDED:** the price charged is the server's price, by the same rule, at the moment the order is placed. The cart's
  price is never read. Each line keeps the price it was placed at; a price changed afterwards does not change the order.
- **The buyer pays the total they saw, or is asked again (2026-12-24; the owner approved the fix, the details are GUESS).**
  Checkout sends the total it showed, delivery included (`seenTotalEgp`). When the server's own total differs, up or
  down, by any amount, nothing is written and the order is refused `PRICE_CHANGED` with the new goods, fee and total.
  The page shows those figures, says what each was and is now, and the button becomes "Accept & order"; only that
  press orders, with the same key. It is never the price charged, only a check. An order already placed comes back for
  its key whatever the prices are now.
  - GUESS: the price is checked before the stock and the cash limit, so a new price is never hidden behind another
    refusal. If the new total passes the cash limit, the page says that too, before they accept.
  - GUESS: a page opened before this existed sends no total and is charged the price of the moment, as before.
- **DECIDED:** the stock shown is a band — In stock / Only a few left / Out of stock — never a count. Worked out from what
  can be sold now (verified batches less every live hold, a shop order's included, less what is kept for merchants), with the website's band rule
  (low at the product's minimum, else 5).
- **DECIDED 2026-12-27** (owner: "when there are 60 pcs left it shows out of stock in website, and i can control it however i
  want"): **units kept for merchants**. Each product has a number in its details, under Online store, 0 until a partner sets it. The
  store sells only what is above it: at or below it the product shows out of stock and checkout refuses it. The office is
  not limited by it: those units are for a merchant's sale. The buyer is never told.
  - DECIDED 2026-12-27 (owner: "product cards should show me how much in stock"): each card there says how many are on the
    shelf, kept units included. Only partners see it; the store still never shows a count.
  - GUESS: the number stays as set. It does not go down when the merchant takes the units, so set it back to 0 then, or
    the next shipment is kept as well. It is not tied to one merchant: any office sale can use the units.
  - GUESS: an order already placed is not undone when the number goes up, and a partner confirming a cash order whose
    20 minutes ended, or taking a late payment, may use the kept units: a person decides those.
- GUESS: at most 10 of one product and 20 lines per order (`SHOP_MAX_QTY_PER_LINE`, `SHOP_MAX_LINES`); two lines of
  the same product count together (`SHOP_QTY_LIMIT`).
- **DECIDED 2026-12-27** (owner: "i can enter the old price and new price in admin (optional of course) , and in store it shows
  as offer"; design A, the tag off the phone's picture): **offers**. A product's details have, under Online store, its
  selling price and an old price. The selling price is the store's price, what the buyer pays (and a walk-in in the office); the old one is only
  shown, crossed out, with "−19%" and what is saved.
  - The old price must be higher than the new one (`OFFER_NOT_LOWER`). If the price is raised later to the old one or past
    it, the offer goes off the store by itself, and the product's details say so. Clearing the old price ends it; the price stays.
  - GUESS: a sold-out product shows no offer. The percentage is rounded down. There is no end date.
  - GUESS: a product on its default price has that price written down when it goes on offer, so it stops following the cost.
  - Google is told the old price as the price and the new one as the sale price. It should be a price it was really sold at.
- **DECIDED:** no coupons in the first version. Quantity is a whole number ≥ 1; an order totals more
  than zero (database checks: line = price × qty, total = goods + fee, goods > 0).
- **Addresses (slugs).** Products and categories have a unique URL slug made from the English name when they are
  created (a database trigger, so every way a product is made gets one), backfilled for existing ones, editable on
  `PUT /website/products/:id` (`SLUG_INVALID`, `SLUG_TAKEN`). GUESS: renaming a product keeps its slug, so a shared link
  never breaks; a clash takes `-2`, `-3`.
  - **DECIDED 2026-12-27** (owner: "so i guess we dont make it editable from admin ?"): the address of a product in the store
    cannot be changed (`SLUG_LOCKED`), its card only shows it. Nothing forwards an old address, so a change would break
    shared links and lose what Google knows of the page. GUESS: a hidden product's can still be corrected, for a typo.

### Placing an order

- **`/llms.txt` — DECIDED 2026-12-31** (owner: "yes add llms.txt and ship it"): one plain file that tells an AI assistant what the
  shop is and where its pages are, in English and then in Arabic: every published product with its price (and the price before an
  offer), in stock or sold out, the categories, the guides and the shop's pages. It writes itself from what the pages show, so
  nobody keeps it up. It never says how many pieces there are, a delivery fee, or where to transfer money; while ordering is
  closed it says so. When the shop does not answer, or is closed for maintenance, it asks to come back later rather than say
  that nothing is sold. Search engines are told not to list it. It uses the words written for search engines (موتوسيكل),
  since no buyer is led to it. Nothing proves that the large assistants read such a file.
- **What is saved in the office shows in the store at once — DECIDED 2026-12-31** (owner: "I just updated … with the offer
  prices but nothing in store changed ??", then "fix and ship immediately"). The home page is kept ready made so it opens fast,
  and took 2 to 5 minutes to follow a change. Now the API tells the store after every save (a price, an offer, a photo, a
  banner, a sale, an online order), and every kept page is made again at its next opening. If a message is lost the page still
  comes right by itself after those minutes. The same holds for what no person saves, such as a hold that ends by the clock.
- **Nothing jumps when a page is opened or refreshed — DECIDED 2026-12-31** (owner: "a split second flash layout shift thats
  not acceptable, put skeleton or anything with the same exact sizes"). What is not known yet keeps its exact place, or is
  right the first time: the search box is in the page before it is awake (and keeps what was typed), the countdown shows the
  real time left at once, and the cart's totals wait until the rows above them are known.
- **Browsing and ordering are two switches — DECIDED 2026-12-31** (owner: "launch the prod store right now but close ordering
  until 1/1 with timer countdown, the timer does not allow ordering but it self either i will").
  - **Ordering** is the office's: Website CMS → Shop → "The shop takes new orders". Off, everything can be looked at and put in
    the cart, and every order is refused by the server (`SHOP_CLOSED`).
  - **The opening day** is asked for beside it while it is off. With one, the store counts down on every page to the start of
    that day in Cairo, large on the home page. Without one it says only that no orders are taken now.
  - **The countdown opens nothing.** At zero, and however long after, the store says "Ordering opens very soon" and orders are
    still refused, until a partner turns ordering on. A page left open past zero looks again once a minute while somebody has it in
    front of them (GUESS), so it opens by itself for whoever is waiting.
  - Turning ordering on ends the countdown and forgets the day, also when it is early. Turned off again later, there is no old
    day to count to.
  - A day that has passed cannot be chosen (`SHOP_OPENS_PAST`); one already saved that has since passed does not stop the other
    settings from being saved. During maintenance there is no countdown.
  - Whether the public sees the store at all, or Coming Soon, is on the server ([Opening the store](../deployment.md)).
- **DECIDED:** InstaPay or cash on delivery, chosen at checkout; no payment gateway. The method cannot be changed once
  placed (GUESS: no office switch in the first version either — cancel and re-order).
- One transaction: the products' batches are locked (as a sale locks them), availability is read after the lock, every
  line priced from the server, the delivery fee added, the units **held** (`inventory_reservations` with
  `shop_order_id`, FIFO like a sale), the order written. Two checkouts racing for the last unit queue on the lock; the
  second is refused `NOT_ENOUGH_STOCK` (no count in it).
- **Idempotent (DECIDED):** the checkout page makes one key; placing again with it returns the same order (200), never a
  second — the unique index settles two that arrive together. GUESS: a key answers only to the phone that placed it;
  another phone gets `IDEMPOTENCY_KEY_REUSED`, never the first buyer's address.
- Refused: a total that is not the one the buyer saw (`PRICE_CHANGED`, above); shop closed (`SHOP_CLOSED`); maintenance on (`MAINTENANCE`); cash on delivery switched off (`COD_DISABLED`); InstaPay
  with no address set (`INSTAPAY_UNAVAILABLE`); a governorate not delivered to (`GOVERNORATE_NOT_DELIVERED`); cash on
  delivery above the cap (`COD_LIMIT`, on the total with the fee); a phone that is not an Egyptian mobile
  (`PHONE_INVALID`: 010/011/012/015 + 8 digits, `+20`/`0020` and spaces accepted); a phone with three orders waiting
  (`SHOP_TOO_MANY_WAITING`), or cash from one that refused two parcels (`COD_NOT_FOR_THIS_ORDER`), both in "What a phone did
  before", below.
- **English digits only (DECIDED 2026-12-24, owner: "no only english").** A phone or an order number is written in
  English digits (0-9). Arabic (٠-٩) and Persian (۰-۹) digits are never accepted or converted, by the page or the
  server. Typed or pasted, they leave the field as it was, and the field says at once to write the number in English
  digits, until its value changes. This holds at checkout and on the two tracking fields. GUESS: the sentence does not
  stop an order when the field already holds a good number.
- **Delivery fee (GUESS):** per governorate, set in the CMS; seeded at Cairo/Giza 75 and every other governorate 100 —
  OPEN until the owner says who delivers and for how much. Free when the goods reach `freeDeliveryFromEgp`.
  **DECIDED 2026-12-24 (owner: "just turn it off now", "we might need it later"):** free delivery is off, so that amount is
  empty and the shop says nothing about it. It was 4,000 for part of that day. To turn it on: Website CMS → the shop's
  settings → Free delivery from, and say it again on the Delivery and returns page, whose sentence was removed.
- **Order number:** `SF-` and seven random digits — readable, not a sequence. **DECIDED:** reading an order needs its
  number **and** the phone; either wrong is the same 404. One exception (2026-12-25): the private link in our WhatsApp
  message, below, which reached that phone already. When the office corrects the phone (2026-12-27, below), the number
  before is a wrong one from that moment.
  GUESS 2026-12-24: the seven digits alone, or `SF3432333` without the dash, are read as `SF-3432333`; still only with the phone.
- **Status:** InstaPay → *Awaiting payment*; cash → *Awaiting confirmation*.

### The hold

- **DECIDED 2026-12-17 (owner: "dont tell the user that a product is booked for him"):** the hold is internal. The
  buyer is never told items are held, reserved or booked for them — the site shows only a deadline to pay (InstaPay) or
  that we will ask them on WhatsApp to confirm (COD), and an expired order reads as cancelled for not being paid or confirmed in time.

- **DECIDED (owner 2026-12-17: "hold should be 20 mins only"):** an order holds its units for **20 minutes** from
  placing (`SHOP_HOLD_MINUTES`; it replaces the plan's 24 hours).
- **InstaPay:** no proof within the 20 minutes → the order is **Expired** and the units go back on sale; the buyer is
  told. The site shows the time to pay as a countdown (mm:ss), the checkout note and the product page say minutes.
- **Cash on delivery (GUESS 2026-12-17):** a 20-minute expiry would cancel every cash order not confirmed
  within 20 minutes — every one placed at night. So a cash order is **not** expired by the clock: when its hold
  lapses the units go back on sale, but the order stays *Awaiting confirmation*. **Confirm** then takes the stock again
  at that moment, like any sale, and is refused `NOT_ENOUGH_STOCK` if it sold meanwhile — the office tells the buyer
  and cancels. The office list and detail say "stock no longer held — confirming re-checks it"; the buyer is shown no
  deadline for a cash order (only that we will ask them to confirm). Asking on WhatsApp does not hold the units longer
  (GUESS 2026-12-25).
- The deadline is the rule, not the job: a hold past its time is not counted against stock even before anything marks
  it. The job marks it — an InstaPay order Expired, a cash order's units released — every 5 minutes on the
  server (`GET /jobs/sweep-holds` runs it by hand); and lazily
  whenever an order is read, a proof is sent, the office list is opened, or an order is placed.
- GUESS: once a proof is sent the hold stops running while the office checks. "Payment not found" restarts it for
  another 20 minutes from the rejection (a late payment has no time to give back — see below).
- An expired or cancelled order holds nothing. An expired order cannot be approved, confirmed or cancelled
  (`SHOP_ORDER_EXPIRED`); the buyer's picture is the one thing it still takes.
- **At zero, while the page is open (2026-12-24):** the InstaPay address, the amount and the QR code go, and the page
  says instead: already transferred? do not pay again, send the picture here. The upload stays, with the picture already
  chosen in it. The time is counted by the shop's clock (`readAt`), not the phone's.
- **The picture comes before "Order again" (2026-12-24, phone audit):** wherever a picture is still taken after the time
  ran out, its form follows the message at once and "Did not transfer? Order again" is a quiet link under it. The button
  used to be the only one in view, so a buyer who had paid could pay twice.

### InstaPay: proof and approval

- **DECIDED 2026-12-26:** no order's page carries a card saying that we never ask for a card number, password or OTP
  (owner: "remove it its useless").
- The order page shows the total, S&F's InstaPay address and name, and the order number to write in the transfer, each
  with its own Copy, and the picture's form right after them.
- **Proof (GUESS: screenshot required, reference optional):** an image (JPEG, PNG, WebP, HEIC) or a PDF, at most 5 MB,
  recognised by its first bytes, not its name (`PROOF_TYPE`, `PROOF_TOO_LARGE`, `PROOF_EMPTY`). Only with the
  right number and phone, while *Awaiting payment* or late (below); otherwise `ORDER_NOT_AWAITING_PAYMENT`. Stored privately;
  only core partners read it, through the office API. A second proof is a second file — nothing is replaced. The order
  becomes *Payment sent — checking* (`PAYMENT_SUBMITTED`).
- **DECIDED:** a partner checks the money really arrived — the screenshot alone is never proof.
  - **Payment received:** the order becomes a **sale** for a B2C customer (the one with that phone, else a new one,
    verified), on the held units, through `SalesService` like any sale — and a payment of the goods, method
    `INSTAPAY`, dated today in Cairo, so it reads **Paid** and counts in the dashboard like any other. Only once: a
    second click or a second partner gets `STALE_VERSION` or `SHOP_ORDER_WRONG_STATUS`.
  - **Payment not found:** with a reason; back to *Awaiting payment*; the buyer is told, with the time to send the right
    picture by, and may send proof again.
- **A picture after the time ran out (2026-12-24; it was refused and thrown away, and the buyer told to order again):**
  the money may have been sent, so the picture of an order that *Expired* unpaid is kept, with the same checks.
  - The order goes to *Payment sent — checking* as a **late payment**. Partners are told it is late
    (`SHOP_PAYMENT_PROOF_LATE`), and the office list and the order say **Paid late**. "Late" is read from the history
    (expired, then a picture); it has no column.
  - The buyer is told: received after the time to pay ran out, we are checking, do not pay again.
  - Its units are taken again with no clock when **all** of them are still free, as a picture in time does. When they are
    not, none are taken and the picture is still kept; the order says its units are not held.
  - **Payment received** then works when the stock is there. When it is not, it is refused in its own words
    (`SHOP_PAID_LATE_NO_STOCK`): the partner cancels and sends the money back.
  - **Payment not found** on a late one (GUESS 2026-12-24): *Expired* again, with the reason; its units go back on sale.
    There is no time left to give back.
  - **How late (GUESS 2026-12-24):** 7 days from the end of the time to pay (`SHOP_LATE_PROOF_DAYS`), or from the last
    "not found". After that `SHOP_ORDER_EXPIRED`: do not pay again, send us the order number on WhatsApp. The order page says
    until when.
    When those days end with the page open, the form goes and the page says to write to us (2026-12-24).
  - A cancelled order takes no picture, and neither does a cash order.
- **The delivery fee (DECIDED 2026-12-27, owner: "delivery should not be other income"):** the sale is the goods. The fee
  is recorded beside it as **delivery fees** (`delivery_fee`, §9), a line of its own: it raises net profit and is neither
  Revenue nor other income. The courier's bill is an expense (`courier`) when paid. Payment received therefore records exactly the order total: the sale's payment for
  the goods plus one ledger row for the fee (none when delivery was free).

### Cash on delivery

- **The buyer confirms from WhatsApp (DECIDED 2026-12-25, owner: "better to send a whatsapp message and the user presses
  confirm", "build the free version"; on the practice shop first; the details below are GUESS).** *Awaiting
  confirmation* → a partner presses **Ask on WhatsApp** on the order and sends the message, already written: the items,
  the total in cash, the address and a private link → the buyer opens the link and presses **Confirm order** → the sale
  (unpaid, on the held units, or on the shelf again if the 20-minute hold lapsed — see the hold) → *Confirmed*. Nothing
  is prepared before that.
  - It is an ordinary message from the shop's phone. A button inside WhatsApp itself needs Meta's paid platform.
  - **How it looks (2026-12-25, owner: "more beautiful, not just text and maybe the link as well"; GUESS):** short blocks
    with bold headings and a symbol each: the order, the cash to pay, the address, what to press, the link. WhatsApp draws
    the link as a card with a picture of the button to press, in the order's language. The card says nothing about the
    order: WhatsApp's servers and anyone the link is sent to can see it.
  - It is a link in WhatsApp and not a button on the site, because opening it there proves the number is theirs.
  - Opening the link changes nothing: WhatsApp opens it by itself to show a preview. Only the press confirms.
  - The link opens one cash order and needs no phone. While the order waits it shows the phone and the address; after
    that, neither. A wrong link, another order's or an InstaPay order's is the same "not found".
  - **The address can be corrected** in the same step: city, street and notes. Only the button confirms, never Enter. Another governorate has another fee, so
    that is a message to us. The old address stays in the order's history. A changed city or street drops the map pin,
    which pointed at the old place; a changed note keeps it.
  - **The buyer can cancel** there while the order waits; it asks once more.
  - Sold out meanwhile: the buyer is told it is no longer available, with no count, that we will contact them, and that
    they can cancel; the partners are told once per order.
  - The sale is recorded under the partner who sent the message, else the longest-standing active core partner. The
    history says the buyer did it.
  - Two presses, two phones, or the buyer and a partner at the same moment: one of them counts, and there is one sale.
    When we were quicker, a buyer who wanted to cancel, or sent a new address, is told it did not happen and to write to
    us, with the message ready. A partner's Cancel carries the order they were looking at, so it is refused if the buyer
    confirmed meanwhile.
  - What the buyer typed goes into our message on one line, never as a link and never in bold.
  - The link works while the shop is down for maintenance, like the order's page, and has no end of its own: an order
    nobody answers waits, as No reply, at the price it was placed at, for 7 days at most (below, 2026-12-27).
  - After 3 hours without an answer the office shows **No reply**: call, send again or cancel.
  - **Not confirmed for 7 days (GUESS 2026-12-27, told to the owner):** counted from placing, the order is then cancelled by
    itself, called or not, asked or not. The history says it was automatic, and not the buyer. The buyer reads "It was not
    confirmed within 7 days." on the page and in the email a cancel sends, and its confirm link says it is cancelled. An
    order confirmed or corrected at that very moment stays: the clock cancels only the order it saw waiting.
  - Without `SHOP_TICKET_SECRET` or the shop's own address (`STORE_ORIGIN`) no link can be made: the office says so and
    offers the call.
  - The office's own **Confirm** and **Cancel** stay, for a number without WhatsApp and for an answer by phone.
  - The link's key is made from the order and how many times its phone was corrected (2026-12-27). Correct the phone and
    every link sent before is "not found" at once; links of orders whose phone was never corrected keep working.
- **Delivered — cash received:** records a **cash** payment of what the sale still owes for its goods, plus the fee as
  delivery fees, once. Nothing returned, that is exactly the order total. GUESS: "received" means the courier has the
  cash; when the courier pays S&F is not tracked in the first version.
- **The buyer keeps only part (2026-12-24; "Delivered" and "Refused at the door" were both refused for ever):** the
  office records the return of the rest on the sale, as any return, then presses Delivered.
  - The office shows the exact cash to take (`cashDueEgp`) on the order and again before the partner confirms, with why
    it is less. The delivery fee is still due in full.
  - The press carries the amount that was shown. If the sale changed meanwhile it is refused (`SHOP_CASH_CHANGED`) and
    the new amount is shown.
  - Money recorded on the sale **by hand** is still refused (`SHOP_SALE_ALREADY_PAID`): reverse that payment, then press
    Delivered. The two are told apart by the sale's payments, not by what it owes; a reversed payment does not count.
  - Everything already returned by hand, or the sale cancelled on the Sales page: there is no cash, so Delivered is
    refused (`SHOP_SALE_RETURNED`) and not offered. Refused at the door closes it, and asks about the fee.
- **Refused at the door → Returned:** what is still out of the sale is returned through the existing sale return (credit
  note: it owes nothing) and the units go back to the batches they left. Units already returned by hand are not returned
  twice; with none left, it only closes the order (2026-12-24).
  - **The buyer pays the delivery fee — DECIDED 2026-12-26** ("when refused on door the client should pay the delivery"),
    **unless the item is faulty or the mistake is ours** (his rule for returns, 2026-12-24: "if faulty he dont pay
    delivery").
  - The office answers "Did the buyer pay the delivery fee?": the courier took it, not owed (faulty, or our mistake), or
    they would not pay. No answer is refused (`SHOP_FEE_ANSWER_REQUIRED`). The answer stays in the order's history. With a
    free delivery there is no fee to ask about; since 2026-12-27 the partner can tick "It was faulty, or our mistake", so
    that it is not held against the buyer (GUESS).
  - The fee is recorded only when the courier took it: the whole fee, once, in cash, as delivery fees, as on Delivered. When
    they would not pay, nothing is recorded: no debt is kept against them (GUESS).
  - It is asked even when every unit was already returned by hand (GUESS).
  - The buyer is told before ordering: at checkout with cash chosen, with the amount, and on Delivery & returns. Afterwards
    the order's page and message say that the delivery is all they paid.
  - **What condition it came back in (2026-12-27; GUESS):** asked per unit as for Return, below. It starts at good, except when
    the fee was not owed: then something was wrong with it, so the partner says it, and silence is refused
    (`SHOP_CONDITION_REQUIRED`). Lost means the courier lost it: when all of it is lost the fee is not asked for and
    cannot be recorded (`SHOP_LOST_FEE_PAID`), and the buyer reads "Lost on the way", never "refused".
  - A parcel paid by InstaPay and refused at the door, or lost, goes through **Return** (below).
- GUESS: the CMS can cap cash orders (`codMaxTotalEgp`, off until set).

### Shipping, delivery, cancelling

- **DECIDED:** nothing ships before it is ready: InstaPay only once *Paid*, cash only once *Confirmed*
  (`SHOP_ORDER_WRONG_STATUS`). Shipped → Delivered.
- **Cancel** (with a reason) from any status before shipping. GUESS: a shipped order is not cancelled — it ends
  Delivered or Returned; a return after delivery is its own step, below. Before a sale exists the hold is
  released. A confirmed cash order's sale is cancelled (units back, it owes nothing); when part of it was already returned
  by hand, the rest is returned instead, and when all of it was, only the order is closed (2026-12-24).
- **Cancel after payment is a refund (DECIDED):** the partner sends the money back by InstaPay, then cancels with
  `refunded: true`; without it the cancel is refused (`REFUND_REQUIRED`). The refund is recorded as the existing
  return, refunded in cash (the goods' revenue and cash go back out), and the fee's income is undone by a reversal row
  — so the sale never shows paid money that was sent back. Only what is still out is returned (2026-12-24).
- **Cancel with a picture sent and no sale yet (2026-12-24):** the money may have arrived all the same, so the partner
  answers "Did the money arrive?" (`SHOP_MONEY_ANSWER_REQUIRED` without an answer). If it did, they say it was sent back
  (`REFUND_REQUIRED` otherwise). No money was recorded received, so none is recorded refunded (GUESS, as before): the
  answer is kept in the order's history. Asked for a picture that was not found before, too.
- **What the buyer is told about money (2026-12-24; "nothing more is needed from you" was said to everyone):** on the page,
  in the email and in the WhatsApp text.
  - Paid, then cancelled: how much was sent back by InstaPay (the order total).
  - A transfer that had arrived while being checked: it was sent back. No figure, since none was recorded (GUESS).
  - Any other InstaPay order: if you already transferred, send us the order number on WhatsApp and we will send it back.
    Also when the partner answered that it did not arrive (GUESS: a transfer can land later).
  - Cash on delivery: nothing more is needed from you.
- Every office action names the version it saw (`STALE_VERSION` otherwise), is core-partner only, and is audited
  (`SHOP_<ACTION>` on `ShopOrder`). Each status change is written into the order's history (who, when, why).

### Editing the phone and the address before it ships (2026-12-27)

- **DECIDED 2026-12-27** (owner: "yes build them all"): **Edit details** on the order's page, in every status before *Shipped*:
  the buyer's name, phone, city or area, address and notes. The rules are checkout's own (an Egyptian mobile, English digits).
  The details below are GUESS.
- **Not the governorate:** its delivery costs another amount. The pop-up says to cancel and have the buyer order again.
- What was there before stays in the order's history with who changed it, for the office only. The buyer is not messaged and
  sees no step for it. It moves no status, no clock and no money, and an order corrected today is not a sale made today.
- Another city or street drops the map pin, as the buyer's own correction does. A name, a phone or a note keeps it.
- **A corrected phone changes who may see the order.** The number before no longer opens the page, cannot send the picture
  of a transfer, and its confirm link stops working at once, also if the phone is later put back. "Asked on WhatsApp" is
  cleared, so the partner is offered to ask the new number. A buyer who mistyped their number opens the order with the right one.
- **When it is already a sale,** its customer is corrected with it only when they are nothing but this order (no other order,
  payment, request, plan, branch or login) and no other B2C customer has the new number. Otherwise the customer is left as they are
  and the partner is told which of the two it was. A sale never moves and customers are never merged.
- Two partners at once: one is saved, the other is told the order changed (`STALE_VERSION`). A buyer who presses Confirm or
  Cancel in their link while the address is being corrected is still heard, unless the phone was corrected too.
- The change log says "Buyer's details corrected" (`SHOP_DETAILS_CHANGED`), with before and after.

### What a phone did before (2026-12-27)

**DECIDED 2026-12-27** (owner: "yes build them all", on the list that had a phone that keeps refusing, and too many open
orders). The numbers and the details are GUESS: `SHOP_MAX_WAITING`, `SHOP_NO_CASH_REFUSALS`, `SHOP_NO_CASH_MONTHS`.

- **In the office,** under the buyer's phone: how many of its other orders were delivered, refused at the door, returned,
  cancelled, never paid, or are still open. Pressing it lists that phone's orders. The list has a small mark on the row. From
  one real refusal it is an amber warning.
- **A real refusal** is a cash order turned away at the door that was not our doing. Never held against the buyer: it was
  faulty or our mistake, the courier lost any of it, or it is from before the office was asked why (2026-12-26). Those are
  counted apart. One definition for the office and for checkout (`refusedOn`, `shop-phone-past.ts`).
- **At most 3 orders waiting at a time per phone,** to be paid or to be confirmed. The next is refused
  (`SHOP_TOO_MANY_WAITING`), at the ordering button and beside the phone, with the way to their orders and to our WhatsApp.
  An order whose picture was sent, or that is confirmed, no longer counts.
- **2 real refusals in the last 12 months: no cash on delivery** (`COD_NOT_FOR_THIS_ORDER`). The buyer reads only "Cash on
  delivery is not available for this order. Please pay by InstaPay.", never why: whoever typed the number may not be the one
  it belongs to. Cash is switched off at checkout and InstaPay is picked; nothing is ordered until they press again. The
  office reads why on the order.
- Asking again for an order already placed always gives that order back, whatever the phone did since.
- It goes by the phone on the order, so correcting it in the office takes the order's past with it. The office's correction is
  not held to the 3.
- **Known limit:** anybody can type somebody else's number and fill its three places, the unpaid ones for 20 minutes and the
  cash ones until a partner cancels them or 7 days pass. That buyer is pointed to WhatsApp.

### Return, on a finished order (2026-12-27)

- **DECIDED 2026-12-27** (owner: "it should be delivered normally then refund is an extra step return that can happen to any
  finished order", "this can be recorded as cash", "yes build them all"): one **Return** button on the order's page. When a
  buyer may return something is under "Reaching the shop, and its pages". The details below are GUESS.
- On a *Delivered* order, whichever way it was paid, and on an InstaPay order still *Shipped* that the courier brings back or
  lost: it was paid, so "Delivered" would tell its buyer something untrue.
- **What came back,** per unit: *good* goes back on the shelf; *damaged* and *lost* never do, and their cost stays spent (the
  sale return's `restock: false`, with which of the two kept in `sale_return_items.lost`). One line can come back in more than
  one condition. Never more than is still out, counting what was returned by hand on the Sales page.
- **The delivery fee** is given back when the item is faulty or the mistake is ours, otherwise kept: the partner answers, and
  nothing is chosen for them. Asked only while a fee was really recorded and not undone, so it goes back once at most.
- **The money** is what the sale return works out, never a figure from the page. The pop-up shows the exact amount, the partner
  sends it and says so (`SHOP_RETURN_SEND_MONEY` otherwise). The press carries the amount shown: if the sale changed meanwhile it is
  refused (`SHOP_REFUND_CHANGED`) and nothing is recorded. It is recorded as money sent back; how it was sent is not kept.
- From *Shipped* all of it comes back at once (`SHOP_RETURN_WHOLE`): if the buyer kept part, press Delivered, then Return. From
  *Delivered*, part or all. All back → *Returned*. Part back → it stays *Delivered*, reads "Part returned", and the rest can
  come back later.
- Everything was already returned by hand on a delivered order: Return only closes it, and can still give the fee back.
- The sale still owes money (its payment was reversed on the Payments page): refused (`SHOP_SALE_STILL_OWES`). Money that is
  not there is not sent back; that return is recorded on the Sales page.
- **What it is called.** Only a cash order that never arrived is "Refused at the door". After a delivery, and for an InstaPay
  order brought back by the courier, it is "Returned"; all of it lost on the way is "Lost by the courier".
- **The buyer is told** on the order's page, in the email and in the WhatsApp text: what came back and how much was sent back,
  the fee included or not. Never the condition we wrote down. A message tells that return; the page shows all of them.
- A return recorded by hand on the Sales page shows on both order pages too, with its reference: both read the sale's returns.
- One transaction: the order, the return, the refund, the fee and the history are written together or not at all. Two partners,
  or a partner and a return by hand, at the same moment: no unit comes back twice and no money is sent twice.

### Telling the buyer and the office

- **Office (§10):** every active core partner gets `SHOP_ORDER_PLACED` and `SHOP_PAYMENT_PROOF_SENT` (the one that needs
  action; `SHOP_PAYMENT_PROOF_LATE` when it came after the time to pay), and what a buyer does from the WhatsApp link: `SHOP_ORDER_CONFIRMED_BY_BUYER`,
  `SHOP_ORDER_CANCELLED_BY_BUYER`, `SHOP_ORDER_CONFIRM_SOLD_OUT` (2026-12-25); in the bell and pushed, after the commit; a failure is logged and never fails the order.
- **Buyer (decided 2026-12-20)** — one email per status change for orders with an email address, in the order's language (Arabic or English, from checkout):
  placed (with the InstaPay details), proof received, paid, payment not found (with the reason), confirmed, shipped,
  delivered, returned, cancelled (with the reason, and what happened to their money), expired.
  - **The time to pay by** is in the payment message and in "payment not found" (2026-12-24), in Cairo time.
  - **Expired** says, on the page, in the email and in the WhatsApp text: if you already transferred, do not pay again, send
    the picture (or the order number on WhatsApp); and only then that they can order again (2026-12-24).
  - **Google and Apple** are the storefront sign-in options. Signed-in checkout requires a valid order email and prefills the verified provider address when available. Guest checkout keeps email optional. Only the signed-in identity links orders to an account.
  - **The office keeps who signed in (DECIDED 2026-12-31, owner: "i need to see in admin customers from store signed in from
    apple or google, or a guest by phone", then "start saving it today").** Google or Apple, the email and name they sent, and
    the first and last time the person was at their account or the checkout, whether or not they order. An order placed signed in saves
    it too. A blank never wipes what is known: Apple sends no name, and may send an address that hides the real one. An
    order with no sign-in is a guest's. Someone who signed in before this and did not come back is not known.
    GUESS: whoever never ordered is forgotten 13 months after they were last here, as long as a visit's summary; whoever
    ordered stays, as their orders do.
  - **Store customers (DECIDED 2026-12-31, owner picked design A: "go with the own page").** A page under Online Store, for core
    partners only: everyone who signed in or ordered, one row a person, with how they came (Google, Apple, guest), their
    orders and what they spent. The cards count each kind and choose it; pressing a person shows their email, phone, last
    address and orders, with WhatsApp and Call. Every online order carries the same mark and leads to its person.
    - GUESS: who a person is. An order placed signed in is that sign-in's. A guest order belongs to the sign-in that last
      ordered with the same phone, and that person shows both marks. Otherwise the phone is the person. Two sign-ins stay two
      people even with one phone. This is the office's view only: a buyer never sees a guest order in their account.
    - GUESS: "Spent" is the goods they paid for and kept, without delivery: InstaPay once the payment is received, cash once it
      is delivered, at what the sale is worth now (§4), so a return or a price cut lowers it. Cash still on its way,
      waiting, cancelled, expired and refused orders add nothing.
    - The mark on an order is how that order was placed, also when its phone belongs to someone who signed in.
    - Someone who ordered signed in before the sign-in was kept reads "Signed in", never "Guest". They are under Everyone and in
      no card of their own. The real store has none: it was kept there before the first order.
    - GUESS: "Latest first" goes by the last order or the last sign-in, whichever is later, and each row shows that date.
      The cards count within the search and the Orders filter. A person's page lists their latest 50 orders.
    - The link to a person never holds a phone: a guest is opened by the id of one of their orders. What a partner types in
      the search is in the address, as in every office list.
  - **A signed-in buyer's details come back** at checkout from their last order placed while signed in: name, phone, governorate,
    city, address, delivery notes, email and, since 2026-12-23, the map pin. All can be changed. The pin comes back
    unconfirmed: the buyer confirms or removes it before ordering, so an old location is never sent unseen. A guest
    order is never linked to an account by its phone or email, so its details do not come back.
  - **A signed-in buyer keeps their delivery details in their account (DECIDED 2026-12-31**, owner: "I should be able to enter
    my address details from profile page in store, I dont have to add the address at the checkout phase right ?"**).** The
    account page has a Delivery details card: name, phone, governorate, city, address, map pin and courier notes, by the
    checkout's own rules and for a governorate we deliver to. Saved once, every checkout opens with them, the first one too.
    - GUESS: one address a person. What they saved wins over what their last order said. An order sent somewhere else does not
      change it; only the account page does. With nothing saved, the last order's details are shown there and used, as before.
    - GUESS: a pin from an order is confirmed before it is kept, and so is the old pin when the city or the street is changed. The checkout still asks about any pin before it is sent.
    - GUESS: Remove takes the saved ones away, and the last order's come back. The email is not part of it: it is the sign-in's.
    - Only the person signed in reads or changes them. A guest has none (their own device remembers the last order). The office
      does not see them: an order says where it goes. They go when the person is forgotten (13 months, above).
    - The Privacy page says they are kept and can be changed or removed on the account page (owner, 2026-12-31: "yes ship it now").
    - Saving or removing them clears what was typed at the checkout in that tab, so two addresses are never mixed.
  - **Email** goes to the address saved at checkout through Resend's HTTP API when `SHOP_EMAIL_API_KEY` and `SHOP_EMAIL_FROM`
    are set (it needs the shop's domain); otherwise skipped and logged. An email failure never fails the action.
    Each update includes Night Ride HTML and plain text in the checkout language. The order button uses
    `STORE_ORIGIN` (HTTPS or local development) and the order number alone. If the origin is missing
    or invalid the button is omitted. The buyer still needs their phone number to look up the order.
  - **WhatsApp:** every office action returns the message already written and a WhatsApp link to the buyer (not `wa.me`, which
    breaks every emoji on the way);
    the partner presses send. The message that asks a cash order's buyer to confirm carries their private link (above).
    WhatsApp login and automatic WhatsApp updates are out of scope.
  - The order page always shows the live status (number + phone).
  - A cash order reads “Awaiting your confirmation” to its buyer and “To confirm” in the office (2026-12-25).

### Reminders for orders nobody acts on (2026-12-27)

**DECIDED (owner: "yes we need reminders").** Every active core partner, in the bell and on the phone. The times are GUESSES,
told to the owner; they are counted from when the order got its status, and correcting its address does not restart them:

| What waits | Reminded after | Event |
|---|---|---|
| InstaPay picture to check | 1 hour | `SHOP_PAYMENT_WAITING` |
| Cash order to confirm | 24 hours | `SHOP_CONFIRM_WAITING` |
| Paid or confirmed, not shipped | 24 hours | `SHOP_SHIP_WAITING` |
| Shipped, not delivered or returned | 7 days | `SHOP_DELIVERY_WAITING` |

- One alert per kind: how many wait too long, and the oldest one's number and buyer. One order: it opens it. More: the list,
  filtered to them.
- Again every 24 hours until somebody acts. Another order of the kind getting late is said at once, with all of them, and the
  24 hours then start again for all of them.
- None from 22:00 to 09:00 in Cairo; what got late at night is said at 09:00.
- Sent by the shop's five-minute job. Two servers, a second run or a restart never send it twice.

### Office catalog and order filters (2026-12-21)

- The Website CMS Products tab shows core partners every product as a card for reading only (owner 2026-12-29: "its just informational", design D the same day, the photo on top with the price tag on it): the selling price, with the old one crossed out on an offer, stock and units, how many are kept for merchants, whether it is in the store, hidden or needs a price, a star when featured. No web address. The card opens the product's details, whose **Online store** part is the only place to change these: show in the store, featured, selling price, old price, units kept for merchants and web address, saved with the page's one Save button (prices first, so a product never enters the store at its former price). The card's cover uses the primary upload's card image, then the original, with the first gallery photo as a fallback when there is no upload. Missing images show the empty state. Publishing a product does not open the store or checkout.
- Its Filters hold three choices that work together: shown on the site (published or hidden) and, since 2026-12-27 (owner: "i want to filter by featured as well"), Featured or not, and since 2026-12-29 (owner) In stock, Low stock or Out of stock, by the tag on each card: what the store can sell, so units kept for merchants do not count. Since 2026-12-30 (owner) also **In + low stock**, everything the store can sell. Since 2026-12-31 (owner) the search and the three are in the address (`q`, `published`, `featured`, `stock=in-low|in|low|out`): a refresh keeps them, and leaving a product opened from the list, saved or not, returns to it as it was.
- `GET /shop/orders` applies search, payment method (`COD` or `INSTAPAY`) and the date the order was placed. The periods `today`, `yesterday` and `week` use Cairo calendar days. Last 7 days includes today and the six preceding days.
- The five counts in `meta.counts` cover all matching orders across pages before applying status. Payments to check counts submitted proofs, Orders to confirm counts cash orders awaiting confirmation, To ship combines paid and confirmed orders, and Shipped counts what is out with the courier now (its own card since 2026-12-26, owner). Status narrows the rows, pagination total and needs-action count. Clearing one filter preserves the others. Changing filters returns to page one.
- Today's online sales is a separate shop-wide figure and stays unchanged when the list is filtered.

### Today's online sales (office heading)

- **GUESS 2026-12-17:** `GET /shop/orders/summary` (core partners) answers `todaySalesEgp` and `todaySalesCount`: the
  shop orders that **became a sale today** — payment received (`PAID`) or cash confirmed (`CONFIRMED`), the day read
  in Cairo — and are still a sale: not cancelled, not refused at the door (`RETURNED`), and their sale not cancelled or
  wholly returned since (with Return as by hand, 2026-12-27). The figure is the **goods only** (the order's subtotal): the card says "sales", the sale is the
  goods, and the delivery fee is a line of its own booked beside it, not revenue. A partial return after delivery does not
  lower it.

### What the public API never says

Cost, landed cost, batches, cycles, suppliers, a stock count, office notes beyond the reason given to the buyer, a
proof file, or another buyer's order. A refusal about stock names the product, never how many are left. What a phone did
before is for the office alone: the buyer is never told that refusals are counted, or that they are why cash is not offered
(2026-12-27).

### Spam

- GUESS: writes (`POST /public/shop/orders`, the proof upload) are capped per address — 10 every 10 minutes; reads of
  an order 60, opening a WhatsApp link 60, answering in it 20 (2026-12-25) (`TOO_MANY_REQUESTS`). A `PRICE_CHANGED` refusal is not counted, because our price moved and not the buyer
  (GUESS 2026-12-24: at most 10 of those in 10 minutes, so a script gains nothing by it). In memory per instance; loopback is not counted outside production (the test
  suites). Cloudflare Turnstile only if fake orders appear.
- The gateway passes on the visitor's own address and only that one. Until 2026-12-24 it passed none, so the API counted all
  buyers together and ten orders in ten minutes would have closed checkout for everybody.
- A honeypot field (`website`) a person never sees: anything in it is refused (`SPAM`).

### At the same moment (2026-12-23)

Tested on a throwaway database on every push (`apps/site/tests/real-api/races.spec.ts`), never on the real books:

- Buyers after the last pieces, or a buyer and a counter sale: only what is there is sold; the rest are told there is not enough.
- Two partners pressing buttons on one order: one wins, the other is told the order changed. The sale, the money, the delivery fee and a refund are each recorded once.
- Delivered while a return or a payment is recorded by hand on its sale: the sale is locked by all three (2026-12-24), so the
  goods are paid once, and what was paid and what came back never exceed what was sold.
- A picture as the 20 minutes run out is kept, once, as a late payment (2026-12-24). The pieces go to it or to the next
  buyer, never to both. One sent in time keeps them until a partner decides.
- Many orders from one phone at the same moment: they are taken one at a time, so never more than three wait (2026-12-27).
- **OPEN:** the same transfer picture sent for two orders is not noticed. A partner still checks the money in the bank.

### Where it lives

- Model: a new `ShopOrder` (+ lines, history events, payment proofs), **not** an extension of `OrderRequest` — GUESS,
  replacing the plan's guess: a request belongs to a portal shop owner with a login and a verified B2B customer; a
  rider has neither until the office takes the money or the order is confirmed. `inventory_reservations` gains a third
  owner (`shop_order_id`; exactly one of the three, a check constraint).
- Settings: on the `site_settings` singleton (InstaPay, cash on delivery and its cap, free delivery, fees per
  governorate, the static pages). `GET/PUT /website/shop-settings`. Seeded with **placeholder** InstaPay details marked
  as such — OPEN: the real address.
- **The shop speaks to riders (2026-12-17):** the brand, tagline and hero defaults were the old B2B showcase's
  ("S&F Moto Wholesale", "B2B Wholesale", "جملة فقط", "for your shop"). Now: brand **S&F Moto** / **S&F موتو**; tagline
  **Motorcycle accessories · Delivered across Egypt** / **إكسسوارات الموتوسيكل · توصيل لكل محافظات مصر**; hero
  **Gear up for the road.** / **جهّز موتوسيكلك للطريق.** (the Night Ride design). A stored field moves only while it
  still holds the exact old default (migration `20261217220000_shop_b2c_copy`, and the seed): what the owner typed in
  the CMS is never overwritten. Office B2B prices for shop owners are untouched — that business is real.
- **DECIDED 2026-12-18:** The store's Arabic is Modern Standard Arabic, not Egyptian colloquial (owner 2026-12-18: "I
  want normal arabic not egyptian arabic in the store"). Plain, short and warm فصحى مبسّطة: الدراجات النارية, never
  موتوسيكل; إنستاباي and «الدفع عند الاستلام» kept; brand and model names as they are. It covers everything a buyer
  reads: the site's messages, the dev mock, the WhatsApp texts and emails (`shop-messages.ts`), and the seeded tagline,
  hero and static pages — tagline now **إكسسوارات الدراجات النارية · توصيل لجميع محافظات مصر**, hero **جهّز دراجتك
  النارية للطريق.** Stored text moves only where it still equals the exact old default (migration
  `20261218100000_shop_msa_copy`, and the seed). `apps/site/src/lib/msa-words.test.ts` fails if a colloquial form comes
  back. The office (`apps/web`) is not covered by this rule.
- A portal request whose hold lapsed is checked against every live hold, a rider's included, before it is approved
  (TC-INV-115).
- The old B2B inquiry form and the price-visibility settings still work; removing them comes with the office wave.
