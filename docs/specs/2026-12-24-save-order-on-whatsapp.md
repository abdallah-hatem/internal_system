# Save my order on WhatsApp

**Removed 2026-12-25** (owner: "sends to our number its not logical"). Kept as a record.

Owner 2026-12-24: "how can guest that did not copy the order code know anything ?", then "ok build the whatsapp feature".

**What it does.** On an order's page, a buyer taps "Save my order on WhatsApp". WhatsApp opens on the shop's number with
a message already written: the order's number and a link to it. Once they press send it stays in their chats, and the
link opens the order on any phone after they type the mobile they ordered with.

**Rule** (docs/business/24-public-shop.md, "Mobile catalogue and order tracking"): added there in the same commit.

**API, data, roles:** nothing changes. No message is sent by us.

| Case | What must happen |
|---|---|
| InstaPay waiting to be paid, cash waiting for our call, and every later step until the order is over | the button is there |
| Delivered, cancelled, returned, or expired for good | not there: nothing is left to follow |
| Expired, and the page still takes the transfer picture | there: they may have paid |
| The time to pay runs out while the page is open | still there: they may have paid |
| The office has no WhatsApp number | not there; the page is otherwise the same |
| The message | the number, the link, in the page's language; never a name, phone, address or amount |
| The practice shop | the link leads to the shop the buyer is in, not to the real one |
| The link on another phone | asks for the mobile; the order is not shown without it |

**Decided without asking (GUESS):** everyone sees it, also a buyer who gave an email; it sits above the transfer picture,
before they leave for the bank app; Track says the number may be in WhatsApp.

**Out of scope:** opening an order by the mobile alone; WhatsApp messages sent by the system.

**Task:** one, class `ui`.
