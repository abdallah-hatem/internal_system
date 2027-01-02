> Part of the [business rules](../BUSINESS_LOGIC.md) — the index there lists every section. Written 2026-12-27.

## 25. Store stats

How the store is used: who comes, what they open and press, how far they get towards an order, and who left without
one. Office page **Store stats** (`/store-stats`, beside Online orders), for core partners only.

**DECIDED** is the owner's word, 2026-12-27: "I also need stats for my store like number of visits for each page clicks
on buttons who moved through the whole process but did not order at the end etc... need all details". Everything else
here is **GUESS**: the agent's pick, standing until the owner says otherwise. GUESS, and the ground the rest stands on:
the counting is our own, in our own database — no Google Analytics, no outside service, no cookie.

The contract is `packages/shared/src/shop-stats.ts`; the store's part is `apps/site/src/lib/visit-stats.ts`; the API's
is `shop-visits.service.ts` (receives) and `shop-stats.service.ts` (answers).

### What is recorded

Two random numbers: one kept on the device (the **visitor**), one for the **visit**.

- **A visit:** when it began and was last active, the language, light or dark, phone, tablet or computer, the browser's
  family, the site it came from (its host only) and an advert's `utm_source`, `utm_medium` and `utm_campaign`, the
  first page, the furthest step, what is in the cart and its worth, whether it ordered, the total and the way of paying.
- **What happened in it:** pages opened and how long each was looked at; buttons, each by a fixed short name; products
  added, removed or changed in number; searches with how many products they found; the sort chosen; checkout opened;
  delivery details filled in (that they are, never what they say); a field that was missing or wrong, by its name; a
  refusal, by its code; an order placed; an InstaPay picture sent.

- **Where it seems to come from:** the country and the city of the internet connection (owner 2027-01-02, below).

### What is never recorded

Name, phone, address, email, map point, notes, anything typed at checkout, an order's number, the key in a
confirmation link, the IP address, the browser's full description. The page of an order is stored as `/order`, and
nothing after a `?` is kept. In search words a run of six digits or more is dropped, and words with an `@` are not kept
at all. The server holds to this whatever a page sends: a page, button, field or refusal that is not on the fixed lists
is dropped, and so is any product or category that is not the shop's.

- **Who left cannot be called.** Somebody who typed a phone number and left did not agree to be called, so the number is
  not kept and the page says so.
- **A visit is not tied to its order.** Neither row holds the other's number. The visit does keep when the order was
  placed, its total and its products, so somebody with the database open could guess which order it was; the office
  shows no such link.

### Where they were

Owner 2027-01-02: "in store stats can i add more details ? like location where a customer opened the site from ?"; of
three designs he picked the map of Egypt. **DECIDED:** the country and the city are kept, the IP address never, and the
Privacy page says so. The rest is **GUESS**:

- **It is Cloudflare's guess, from the connection.** Phones on mobile data often show as Cairo, and a VPN shows its own
  country. The card says it is rough. Cloudflare sends it with each request when "Add visitor location headers" is on
  (Rules → Managed Transforms). Off, visits have a country and no city.
- **Nobody can write it himself.** The gateway lets the two headers through only on the store's own name and only when
  Cloudflare brings them, and drops the finer ones (the point on the map, the postcode). The page sends nothing about it.
- **The first place heard is the visit's place.** Moving from Wi-Fi to mobile data does not change it.
- **Not known** is its own line, last: visits from before 2027-01-02, and connections Cloudflare cannot place. A visit in
  Egypt without a city is "City not known".
- **One name for each city of Egypt** (`SHOP_STAT_CITIES`), with its Arabic name and its place on the map, however
  Cloudflare spells it. A city that is not on that list is in the table under the name it came with, not on the map.
- The table lists Egypt's cities only; other countries are counted whole. "Visits" is a share of all visits; "Cart" and
  "Ordered" are shares of that city's visits.
- The place is not tied to an order, and the order's own address is never read for it.

### For how long

What happened in a visit is kept **180 days**, the visit itself **13 months**, so a month can be compared with the same
month last year. The daily job removes what is older. A period that reaches further back than the details says from
which day they count. The Privacy page says the same in both languages.

### What each figure means

Days are Cairo days, and **a visit belongs whole to the day it began**, even when it goes on past midnight.

| Figure | Means |
|---|---|
| Visit | Everything one device does until 30 minutes pass without a touch. Two tabs are one visit |
| Visitor | One device with one browser. Somebody with a phone and a computer is two; clearing the browser's data makes a new one |
| Orders | Every order placed on the store in the period, counted visit or not, whatever became of it |
| Per 100 visits | Visits that ordered, out of 100 visits. A visit that ordered twice is one |
| Store sales | The same figure as on Online orders (§24): goods of orders that became a sale and still stand, without delivery |
| The period before | The same number of days just before. A period not over yet is compared up to the same hour |
| Reached a step | The visit got at least this far. Who ordered passed every step before it |
| Left at a step | This is as far as it got, and nothing was touched for 30 minutes. A visit still going on has left nowhere |
| Saw a product | Opened its page, or added it to the cart from a list, or ordered it |
| Filled in their details | Name, phone, city, address and a governorate we deliver to were all there. A signed-in buyer with saved details gets there as checkout opens |
| Left without ordering | Put something in the cart or opened checkout, placed no order in that visit, and has gone. "Came back and ordered" marks one whose device ordered in a later visit |
| Left in the cart | The last cart at the shop's own prices when it was counted, never a price the page sent |
| Time on a page | How long one visit looked at it, on average: only while it is in front, and not after five minutes without a touch |
| Guides, a guide | The list of guides, and each guide by its title (owner 2027-01-02). "Page not found" is an address the store does not have. Both were "Another page" until then, and older visits still say so |
| Ended here | Visits whose last opened page this was, those who ordered included |
| Added, ordered (products) | Visits that did, as a share of the visits that saw it |
| Straight to the store | No site and no advert said where the visit came from: a typed or saved address, or an app that hides it |

Shares always stand beside the count they come from. "Orders" can be more than "visits that ordered": the page says so
when it is.

### When an order counts

Only when the API has placed it. The checkout names its visit in a header beside the order; once the order stands, the
API marks that visit as ordered. A page cannot say that it ordered, and the same press sent twice is one order. If the
counting fails, the order stands.

### Not counted

- Robots (by what the browser calls itself, and browsers driven by a program), pages a browser prepares ahead without
  anybody looking, and the office's product preview.
- **A device switched off.** Opening the store once with `?count=off` stops counting on that device and says so;
  `?count=on` starts it again. Store stats has the link and a button that copies it, for the partners' own phones.
- Whoever blocks storage or scripts, or has no connection. The counting is never in the way: it sends a few seconds
  later or as the page is left, shows no error, and after three refusals leaves that visit alone.
- **Everything, until the store opens.** The gateway in front of the live store refuses every write today
  (`deploy/contabo/gate.mjs`). On opening day it must let `POST /api/v1/public/shop/visits` through, or the page stays
  empty.

### Limits

One call holds 30 events and 16 KB, one address may make 1,200 calls in
ten minutes (many Egyptian phones share one), one visit
1,000 events. An event more than 24 hours old when it arrives is dropped. Hours come from the server's clock: the
page says how long ago a thing happened, so a phone set to the wrong hour changes nothing.

These figures show how the store is used; they are not books. Anybody can send made-up visits to a public address, so
nothing about money is decided by them: orders and sales come from the orders themselves.
