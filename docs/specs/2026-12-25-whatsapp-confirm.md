# A cash order is confirmed on WhatsApp

Owner, 2026-12-25: "once order placed we dont call to confirm i guess its better to send a whatsapp message and the user
presses confirm", then "yes build the free version and put it on practice". Free version: an ordinary WhatsApp message with
a private link. Buttons inside WhatsApp need Meta's paid platform and are out of scope.

## What it does

1. A cash order arrives; the partners are alerted, as before.
2. On the order, a partner presses **Ask on WhatsApp**. The message is written: items, total in cash, address, private link.
3. The buyer opens the link and presses **Confirm**, corrects the address, or cancels.
4. Confirmed: the order becomes a sale by itself, exactly as the office's Confirm makes one. The partners are alerted.
5. No answer after 3 hours (GUESS): the office shows **No reply**. A partner calls, sends again, or cancels.

The rules are in `docs/business/24-public-shop.md`, "Cash on delivery".

## Endpoints

| | Who | What |
|---|---|---|
| `POST /shop/orders/:id/confirm-asked` | core partner | the message was sent: when and by whom |
| `POST /public/shop/orders/:number/confirmation/open` `{ key }` | the link | the order, and while it waits its phone and address |
| `POST /public/shop/orders/:number/confirmation` `{ key, answer, address? }` | the link | `CONFIRM` (address corrected in the same step) or `CANCEL` |

`GET /shop/orders/:id` also carries `confirmAsk` (the message and the link that opens WhatsApp with it), `confirmAskedAt`, `confirmAskedBy`.

Data: `shop_orders.confirm_asked_at`, `confirm_asked_by`, both empty on every order there is. The key is an HMAC of the
order's id under `SHOP_TICKET_SECRET`, 16 letters and digits (95 bits), so it is stored nowhere. It sits after the `#`, which browsers never send: no log,
no referrer. Without the secret or `STORE_ORIGIN` there is no link, and the office confirms by phone as before.

## Edge cases (each has a test)

- Opening the link changes nothing: WhatsApp's own preview opens it.
- A wrong key, a key of another order, an InstaPay order: the same "not found".
- Confirm twice, or on two phones: one sale. Confirm after the office confirmed: shown as confirmed, no second sale.
- Confirm while a partner cancels, cancel while a partner confirms: one of them wins; no sale is left on a cancelled order.
- Confirm after the 20 minutes: the stock is taken again. Sold meanwhile: refused with no count said, partners told once.
- The address corrected: the pin is dropped, the old address stays in the history, the governorate and so the fee do not change.
- The office was quicker: a cancel or a new address that came too late is said (`missed`), with the message to us ready.
- A partner's Cancel, open while the buyer confirms: refused, the sale stands.
- Enter in the city field confirms nothing.
- A link or line breaks typed as a name or an address: neither reaches our WhatsApp message.
- Maintenance mode: the link still works.
- Too short or too long an address: refused, nothing confirmed.
- Stars, underscores or backticks typed as a name or an address: gone, so nothing typed is bold in our message.
- The link's card (title, line, picture) names no order, buyer or address, and gives no address of its own: a preview that
  opened one would lose the key.
- Emoji: `wa.me` turns each into "�" (checked 2026-12-25), `api.whatsapp.com/send` keeps them; phones open the app from both.
- A cancelled order, a shipped one: the link shows how it stands and offers nothing.
- The office marks a message sent on an order already answered: refused.
- After the answer the link no longer shows the phone or the address.
