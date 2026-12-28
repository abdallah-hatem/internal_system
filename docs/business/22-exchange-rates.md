> Part of the [business rules](../BUSINESS_LOGIC.md) — the index there lists every section. Moved here verbatim 2026-11-01.

## 22. Exchange rates  — DECIDED 2026-10-16 (owner asked for the page), details GUESSED

The owner, entering a past cycle with AED, CNY and USD, needs to see and set
the rates the forms start from. An office page, **Exchange rates** (`/fx-rates`),
at the foot of the menu beside Audit Logs and Settings.

| Question | Rule | Status |
|---|---|---|
| What it shows | Every currency, its rate to EGP (to four decimals) and when it last changed; "no rate yet" for a currency without one. One line: these rates only prefill forms — every order, payment and receipt keeps the rate it was recorded at, so a change here restates nothing. | DECIDED |
| Handover freight still to pay (2026-11-20) | The one place a page rate is a cost: what is still to pay of a handover's freight is counted at the page's rate until it is paid (§2). Still not restated by a change here: it is taken again on the next change to that leg's freight, or by Count at today's rate on the cycle page, which says when the page has moved. | GUESS |
| Who | Every office role reads it (`GET /currency-rates` names no roles; the forms of every role prefill from it). Only a core partner changes a rate or adds a currency (`PUT`/`POST`, `@Roles('CORE_PARTNER')`). | GUESS |
| Changing a rate | `PUT /currency-rates/:code`, only for a currency already on the page (404 otherwise, so a typo in a URL makes no currency). Above zero, at most four decimals; EGP is fixed at 1. `null` still means "no rate known". | DECIDED |
| Adding a currency | `POST /currency-rates` with a three-letter code (upper-cased) and a rate, the same rules. A code already there is `CURRENCY_EXISTS`, also when two adds race. | GUESS (no removing a currency: one may be named by old records) |
| One definition | `common/fx-rate.ts` — the code and rate checks, shared with a friend's payment in his own currency (§18). | DECIDED |
| Updated every day (2026-12-28) | The server brings **USD and AED** up to date by itself every day, from a free public table of market rates (its link stands at the foot of the page, as it asks). Every other currency stays typed by hand. It changes the page's rate only: nothing already recorded moves. | DECIDED |
| A rate typed by hand | Stands for that day; the next day's update replaces it. The rate window says so. | GUESS |
| When the update cannot be trusted | Tried three times a day; if the source is down the old rate stays. A move of more than 20% in one day, or a dirham off its peg to the dollar, is not believed and changes nothing: after a real devaluation a partner types the new rate once. | GUESS |
| Market rate, not the paid rate | The table is the middle market rate. A card or an exchange office charges more, so the rate really paid is still typed on the order or payment. | NOTE |
