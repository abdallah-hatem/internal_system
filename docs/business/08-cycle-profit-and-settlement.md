> Part of the [business rules](../BUSINESS_LOGIC.md) — the index there lists every section. Moved here verbatim 2026-11-01.

## 8. Cycle profit and settlement

**Profit is revenue less the cost of what actually sold**, less goods lost on
the way (§2), plus anything a supplier gave back. Revenue and cost are attributed through batch allocations,
not through the cycle's own transactions — a FIFO sale can span batches from
several cycles, so a sale's revenue is deliberately recorded without a cycle.

**Unsold stock keeps its cost with the cycle.** Profit therefore covers sold
units only, and the settlement screen says so.

**DECIDED 2026-08-23 — the three partners fund a cycle equally by default.**
A new cycle starts with all active core partners on it. Their contributions
begin at zero because the capital is not known yet — a cycle costs what its
goods and shipping come to — and "Split equally" fills them in from the landed
cost once it is, to the piastre, with the last partner absorbing the residual
so capital returned matches capital put in. A temporary investor's own money is
excluded from that split; the partners cover the remainder.

~~Equal contributions produce an equal split by construction, which is why no
profit percentage is set: three explicit 33.33s total 99.99 and are rejected,
and choosing which partner absorbs the extra 0.01 is not worth encoding.~~
*Superseded 2026-12-16: a new cycle's profit is split equally whatever each
puts in — see "A new cycle splits its profit equally" below.*

Naming participants when creating a cycle overrides the default entirely.

**Distribution defaults to actual contribution.** 80k / 100k / 120k gives
26.67% / 33.33% / 40%. A custom split can be agreed per cycle. *Since
2026-12-16 every new cycle carries an equal agreed split, so this applies to
older cycles and to a split cleared with "Split by contribution".*

**SUPERSEDED 2026-10-19 by the owner — see the next paragraph and §18 "The
partners repay the friend".** What follows was the rule from 2026-10-11 to
2026-10-19; the code no longer does it.

~~**DECIDED 2026-10-11 (owner) — a cycle a friend paid for entirely splits its
profit equally among its core partners.**~~ *Built 2026-10-11 (L2), removed 2026-10-19.* When every
participant's contribution is zero and friends' payments cover the cycle's whole
cost to fund (§18: the costing's "to fund" is zero and a friend paid something),
the profit — or the loss — goes equally to the cycle's core partners. A temporary
investor on it put in nothing and takes nothing (no share, no fee). A custom split
still overrides it. Every other cycle with no contributions still refuses
(`CYCLE_NOT_FUNDED`): a cycle a friend paid for only partly, or one nobody paid
for at all — rounding must never decide who gets the money (working rules §10).
Settlement preview, calculate/approve and the partners page all read the one
projection, so they agree. Guess made while building it (2026-10-11, open until
confirmed): the rounding residual goes to the last participant whose share is
not zero — not to an investor on the cycle who takes nothing; for every split
that already existed this is the same last line as before unless that line's
share was zero. (The residual rule stays: it applies to any split.)

**DECIDED 2026-10-19 (owner) — the partners repay a friend who paid for a
cycle, in shares they choose, and profit follows those shares.** After a friend
paid for a whole cycle, Split equally set every partner to 0 EGP. The owner: "no
but I need to show that we split money among us to repay the lender which means
that we pay, it looks vague as if we payed nothing, and it does not have to be
equally maybe 30,30,40". A friend's payment is a loan to the partners, not
funding that replaces theirs: what they fund is the whole cycle, and each
partner's contribution is their share of it — directly, or by repaying him.
Profit is split by contribution as on every other cycle (`CONTRIBUTIONS`); with
nothing entered, settling refuses `CYCLE_NOT_FUNDED` whether or not a friend
paid (the `LENDERS` basis is gone). A custom split still overrides. Details in
§18, "The partners repay the friend".

**A temporary investor's fee comes out of their profit, never their capital.**
50,000 gross profit at 15% is a 7,500 fee; the investor keeps 42,500 and their
capital is returned in full. The fee line shown against the investor is a memo
of a deduction already inside their profit share — it must not be subtracted
again when totalling a payout.

**Capital and profit are separate settlement components.**

**Settling pays out and closes.** Approving moves the cycle to SETTLEMENT.
Paying writes one ledger entry per participant and closes the cycle.

**DECIDED 2026-08-21 — closing with stock remaining is refused unless
explicitly accepted.** That stock's cost stays with the cycle, so closing writes
it off. The refusal makes it a decision rather than an accident.

**DECIDED 2026-10-11 (owner) — leftover stock can move to another cycle at its cost.** *Built 2026-10-12 (L5): API, screens, unit and e2e tests (99-leftover-transfer, TC-INV-51..53).*
Instead of writing leftovers off when a cycle closes, the partners can move them to another cycle that is still
open (or to a new cycle started for them). Exactly how:

- **When:** from a cycle in Selling or Settlement (not yet paid out), once every unit is accounted for (received or
  lost). The settlement's "still holds N units" refusal offers it in place.
- **What moves:** per product, all or some of the units on the shelf. The rest can still be written off by closing
  as today. A damaged unit is written off, not moved.
- **At what price:** exactly its landed cost, never re-priced. The moved units keep their original check-in date, so
  they still sell first (§3). *Since 2026-12-01 a move can optionally also carry the leftovers' share of the giving
  cycle's costs, on by default — see "moving leftovers can carry their share of the giving cycle's costs" below; with
  the switch off, everything here holds exactly.*
- **Cycle A (the one giving):** the units leave its stock and it recovers their cost, so they make no profit and no
  loss for A. Its partners get their capital back in full; nothing is written off.
- **Cycle B (the one receiving):** the units join its stock at that cost, and its cost to fund rises by the same
  amount — its partners fund them. When they sell, the revenue and profit are B's.
- **Recorded:** a transfer record (date, from, to, product, units, unit cost, who, why). A's page shows "moved to B",
  B's shows "from A", the original batch in A records the units leaving and B gets a new batch pointing back at it,
  and two matching ledger entries mark it as a transfer between cycles — not cash, not income, not an expense. The
  dashboard's cash and profit do not change.
- **Undo:** only while none of the moved units has sold in B and A has not been paid out. After that it is permanent.
- **Who:** core partners.

Settled while building it (L5, autonomous run 2026-10-11) — **guesses, each OPEN until the owner confirms**:

| Question | Guess built | Why |
|---|---|---|
| "On the shelf" | Verified batches' sellable units, less units held for a shop's request (`availableQty`'s reading). A held unit stays where the shop was promised it. | Never more than is on the shelf; a hold is a promise. |
| Which batch the units come from | Oldest check-in first, as a sale would draw; one transfer line per source batch, each at that batch's own landed cost. | The units that would have sold first move first; nothing is re-priced (§3). |
| The moved batch's check-in | The source batch's own (`createdAt`) and its arrival day. So in B the moved units sell before B's own later stock (§3 FIFO). | "They keep their original check-in date." |
| Allowed targets | Any cycle that is not being settled, closed or cancelled — including one still in planning or on the way. Never the giving cycle. | Its partners fund them; a cycle settling has already counted its stock. |
| "Not yet paid out" | The giving cycle is SELLING or SETTLEMENT and has no PAID settlement. | §8. |
| The record's "why" | Required (500 characters at most), as for every undo. The date defaults to Cairo's today and cannot be later. | Records of things that happened (rule 1). |
| Ledger | Two `cycle_transfer` rows: an INFLOW on the giving cycle (cost recovered), an OUTFLOW on the taking cycle (cost taken on), both pointing at the transfer (`relatedType` `STOCK_TRANSFER`), so neither can be reversed on its own (§9). `cycle_transfer` is in `CAPITALISED_CATEGORIES` and in a new `NOT_CASH_CATEGORIES` (`common/ledger-categories.ts`): not income, not an expense, and not cash — the dashboard's cash in, cash out and cash on hand leave it out through `common/cash-position.ts`. It cannot be typed by hand in the ledger (`LEDGER_CATEGORY_RESERVED`). | No money moved; the goods were paid for once. |
| The taking cycle's cost to fund | `CostingService.fundingFor`: landed cost + stock moved in (transfers that stand). Until 2026-10-19 it also took off what friends paid; it no longer does (§18, "The partners repay the friend"). "Split equally" uses it. The giving cycle's cost to fund is unchanged: its partners did fund those goods and get that capital back at settlement. | §8: "its cost to fund rises by the same amount". |
| Analytics' cycle "investment" | Nets transfers, signed: lower on the giving cycle, higher on the taking one. Profit is not touched on either side — *unless the move carried costs (2026-12-01, below): then the giving cycle's profit rises and the taking cycle's falls by the carried total.* | So the two cycles' figures agree with each other. |
| Paying out after a move | Paying a settlement reads what the cycle holds **now**, not the figures from when it was calculated, so leftovers moved after approval leave nothing to write off. A move and its undo also refresh the unsold figures on either cycle's open (draft or approved) settlement; profit and payouts do not change. | Otherwise the "still holds N units" refusal would describe stock that has left. |
| "None of the moved units has sold in B" | Strict: undo is refused once any sale ever drew from the moved batch — even one since cancelled — or any hold, return, or onward move touched it. The taking cycle must also not be settling, closed or cancelled. | The batch then has history of its own; undoing would erase it. |
| What undo does | Units back on the giving cycle's batches (movement `TRANSFER_IN`), the moved batch and its movements removed (nothing depends on them — the gate above), two balancing ledger rows pointing at the originals, the transfer kept and marked undone with who, when and why. | §9: history is never rewritten; the record stays. |
| Cancelling the taking cycle | Refused while it holds stock moved in (`CYCLE_HAS_TRANSFERS_IN`); undo the move first. | A cancelled cycle "never ordered anything" (§15). |
| Where the goods are | The giving cycle gains a **Moved to another cycle** place, so its units still add up to what it ordered; the taking cycle lists **From CYC-A** apart, with how many are still on its shelf, sold, or moved on — not inside its own ordered total. Recent activity did not list a moved batch as a receipt (the feed was removed 2026-10-17). | §8. |
| "Start a new cycle for them" | Opens the cycle wizard (`?leftoversFrom=`); once the new cycle exists, a link goes back to the giving cycle's page with Move leftovers open and the new cycle chosen. There is one Move form. | A cycle has no honest minimal form (CLAUDE.md §13). |
| The dialog's default | Every product starts at all of it on the shelf; a number typed is never overwritten. | The usual case is moving everything. |

**DECIDED 2026-12-01 (owner) — moving leftovers can carry their share of the giving cycle's costs, in one step, every
line shown; and units out at shops as samples can move with them.** *Built 2026-12-01 on `feature/transfer-carries-costs`,
PR to `dev`, not merged.* The owner: "I would like option 2 where you can do it all in one go, it should also show all
these details so we know this was a part of cycle 1"; and, the same day, "i want to move the samples as well to cycle 3".

- **Optional, per move.** The Move leftovers form has a switch "Carry their share of this cycle's costs", **on by default**
  (the owner asked for it in one go). Off is the 2026-10-11 move exactly. From the API, a caller that says nothing
  (`carryCosts` absent) moves at landed cost only, as every move did before (GUESS — the form always says).
- **The share** = landed cost of what this move takes ÷ the giving cycle's **goods cost**, **exact** — never a rounded
  percent (decision 2026-12-01). The spec's figures for CYC-2026-0001 (fuel 188.20, exchange 269.01, total 987.01) came
  from a share rounded to 7.102%; with the exact share 13,734.20 ÷ 193,382.30 they are **355.10, 188.21, 59.35, 115.35,
  269.02 = 987.03**. The form shows the share to three places of a percent; the lines use the exact ratio.
- **Goods cost** (the denominator, decision 2026-12-01) = the landed cost of every unit the cycle bought and accounted
  for: every unit received into its stock at its batch's landed unit cost, whatever became of it (sold, unsold, at shops,
  damaged, written off, moved out earlier), units moved in from another cycle included, plus every unit lost on the way
  at the cost it was marked lost at (`goodsCostEgp`, `common/carried-costs.ts`). Zero: refused
  `TRANSFER_NO_GOODS_COST`; the move without its costs still goes.
- **Which costs** — exactly the lines the giving cycle's settlement subtracts, read from the one place it reads them
  (`cycleCosts`, `common/cycle-costs.ts`, lifted out of `SettlementsService.project`): expenses charged to it, its parts of
  running costs, goods lost on the way, samples written off, damaged in storage, the exchange difference on repaying
  friends (a gain carries a negative share — decision 19: the financing cost follows the goods, frozen at the move),
  refunds and other income as negatives. Not cost of goods sold and not shipping (inside landed cost already).
- **Per line, to the piastre, half away from zero** (−0.125 → −0.13, decision 2026-12-01). The total is the sum of the
  rounded lines; no line takes a residual. A line whose part rounds to 0.00 is not stored.
- **Every move on the gross lines, sized cumulatively** (decision 2026-12-01, replacing the spec's rule 5; cumulative
  sizing after the review of PR #25): each move's line = round(the giving cycle's own line before anything it carried
  out × (landed cost moved out before, by moves that stand + this move's) ÷ goods cost) − round(the same line × moved out
  before ÷ goods cost). With the line unchanged, any number of moves carry between them exactly the line's share of all
  that moved, rounded once — 1.00 in thirds is 0.33 + 0.34 + 0.33, 0.03 in halves 0.02 + 0.01 — so a part never passes
  its line or takes the other sign; **the last move absorbs the rounding residual**. 10% then 20% carry what one 30% move
  would, in either order. Undoing an earlier move leaves later ones frozen as made (they were right when made); the next
  move is sized on what stands then. A cost recorded between moves: each later move takes only its own slice of it.
  (The spec's rule — net of earlier carries — made two moves carry less than one, and the order decide who paid.)
- **Landed cost moved** for the share is summed as goods cost is: quantity × unit cost exactly, rounded once (not the
  rounded line costs), so a move's share is never above one; a share above one is held at one.
- **Frozen.** Worked out on the server when the move is confirmed, under its locks, and stored on the transfer
  (`stock_transfers.carries_costs / goods_cost_egp / carried_total_egp` and a `stock_transfer_carried_costs` row per line:
  kind, category, the line's total on the giving cycle, the part carried). Never recomputed. "As of the move" = costs that
  exist (recorded and not reversed) when it is confirmed (decision 2026-12-01); the form's table is a preview only
  (`POST /cycles/:id/transfers/preview`, nothing written) and the confirm stores what it then finds.
- **A cost recorded after the move** is not carried; a later move carries its share of it. **A carried cost reversed
  later** on the giving cycle is allowed: its line there can go negative, and that is shown as it is (decision 2026-12-01);
  `check-data` flags nothing for it.
- **Money.** Nothing is cash. The giving cycle's settlement lists "Carried to CYC-B: salaries −355.10 …" (negative cost
  lines, `kind: carriedOut`), the taking cycle's "Carried from CYC-A: salaries 355.10 …" (`carriedIn`); each cycle's
  costs move by the total and the two cancel. A paired `cycle_carried_cost` ledger row per move, like the move's own
  `cycle_transfer` pair — the giving cycle INFLOW, the taking one OUTFLOW (the other way round for a gain) — in
  `CAPITALISED_CATEGORIES` and `NOT_CASH_CATEGORIES`, so the dashboard's cash and net profit, Analytics' profit and loss and
  the ledger's expense figures never see it; each cycle's profit reads the carry from the move's own lines, not from these
  rows. Not typed by hand (`LEDGER_CATEGORY_RESERVED`). Undo writes the mirror pair.
- **Where it shows.** The form: the units, their landed cost, the switch, and before confirming the table (cost, total on
  the giving cycle, share, carried) with the total — "No costs to carry." when there are none, "carries a gain of X over"
  when negative. Each cycle's transfer row: "N units to CYC-B at cost X, with Y of costs" / "from CYC-A: N units at cost X
  + Y of CYC-A's costs", a button opening the same table. Both settlements' breakdowns, Take money, the Partners page and
  the exit preview read the one projection, so all see the carried lines. Analytics' cycle profitability: the giving cycle
  up, the taking one down; its "investment" nets the carry like the move's cost (decision 2026-12-01). The Partners
  page's Running costs section is unchanged (decision 9 — no carried display there).
- **Funding.** The taking cycle's cost to fund rises by landed cost **plus** the carried total, all lines (its running-
  cost parts included); a negative total lowers it (decisions 10/12). This differs from the running-costs rule above that
  a cycle's own part "is not part of the cycle's cost to fund": a carried line is a cost the taking cycle's partners take
  on with goods they fund, so they fund it. Capital taken back early reads the same cost to fund, so its recovered share
  on the taking cycle is a little lower.
- **Profit split.** On the giving cycle the carried total raises profit, split by its split; an investor who exited
  keeps his frozen figures and the relief goes only to those still on (decision 2026-12-01, the exits rule: later changes
  fall on those still on). On the taking cycle it lowers profit the same way.
- **Refused:** `TRANSFER_NO_GOODS_COST` (above); `TRANSFER_CARRY_LOCKED` — carrying from a giving cycle whose settlement is
  approved or paid (decision 2026-12-01; switch off, the move keeps its existing rules), and undoing a carrying move
  there. A draft settlement on either cycle goes stale when a carrying move is made or undone: approving it is refused with
  the existing `SETTLEMENT_STALE_COSTS` (its words now "Costs shared or carried to this cycle changed …"; decision 14).
- **Undo** (existing gates) undoes the carry with it; undoing an earlier move while a later one stands is allowed (later
  moves stay frozen). **Refused** `TRANSFER_UNDO_CARRIED_ON` (review of PR #25) while the taking cycle has since made a
  carrying move out that stands: that move's share was worked out with this one's goods and costs in it, so undoing this
  would leave the third cycle holding a share of costs the taking cycle no longer has. Undo the later move first.
- **Profit already taken from the taking cycle (S18, decided 2026-12-01).** A carry into B after a partner took profit
  from B is allowed. B's profit falls, so his Take money room shrinks (never below zero); a draw already beyond the new
  room comes off his payout at B's settlement under the existing profit-draw rule (PROFIT_DRAWN, and owed beyond the
  payout) — no new refusal.
- **An investor who exited the taking cycle (S29).** His frozen figures never move; the cost carried in falls on those
  still on B, as any later cost does (the exits rule).
- **What an investor sees.** On the taking cycle's page, an investor in that cycle sees what came — units, cost, the
  carried amounts — but the giving cycle's goods cost and its line totals only when the giving cycle is his too (R1,
  review of PR #25).
- **The chain** (decision 13): costs carried in are the taking cycle's own from then on — a later move from it carries
  them on in proportion, merged with its own line of the same kind and category — and the units moved in count in its
  goods cost.
- **Who:** core partners, like the move itself.

**Samples moved with the leftovers** (owner 2026-12-01, "i want to move the samples as well to cycle 3"). The form also
lists the giving cycle's units out at shops — open samples orders' draws on its batches, the one reading in
`common/samples-out.ts` — per shop and product, each starting at all the shop holds (GUESS, as the shelf's do), a number
typed never overwritten. Moved samples units:
- move at their batch's landed cost exactly like shelf units, and count in the landed cost moved (so in the share);
- get a new batch on the taking cycle, as shelf units do — received the units, nothing on its shelf, same unit cost and
  check-in — and the shop's draw is pointed at it (same units, same cost; a part of a draw is cut off into a draw of its
  own, GUESS). The units stay at the shop. A later "They're buying", return or write-off lands on the taking cycle: the
  sale's revenue and cost of goods, the units back on its shelf, the loss.
- leave the giving cycle with no units at shops for them, so its settlement gate (`CYCLE_HAS_SAMPLES_OUT`) no longer
  counts them; the taking cycle's does. The goods card follows: the giving cycle's At shops drops (they are "Moved to
  another cycle"), the taking cycle's At shops tile counts them with "of which N moved in", and its "From CYC-A" line says
  "N at shops as samples" (GUESS: the tile counts moved-in samples though its other stages are the cycle's own order).
- Each samples order is claimed first, as the shop's own decisions claim it, under the cycle locks and before the batch
  locks, so a decision and a move on the same order run one after the other.
- **Undo** points the draw back at the batch it left and removes the moved batch — only while the samples order is still
  open and that draw unchanged on the moved batch; bought, returned, written off or cut since: refused
  `TRANSFER_UNDO_SAMPLES_CHANGED`. A draw the move cut in two is put back together on undo: the cut splits its cost
  exactly (the moved part at quantity × unit cost, the rest keeping the difference), so the whole is the draw it was.
- `check-data` 20.8: while a move stands, no draw it moved points back at a batch of the giving cycle.

Guesses made while building it (each OPEN until the owner confirms): the API default off when `carryCosts` is absent; the
taking cycle's At shops tile counting moved-in samples; samples rows starting at all the shop holds; a part of a draw cut
into its own draw; costs waiting to be shared (running costs not yet assigned) are not assigned by the move — only what the
settlement would read at that moment is carried.

**DECIDED 2026-12-22 (owner) — a cost with no cycle is the business's: the core partners pay it, from their payouts, and no cycle bears it.** *Built 2026-12-23 on `feature/business-costs`, not merged; the owner's rule is the first four rows, the rest marked GUESS.* Asked why a new cycle with nothing sold showed a profit of -430 (half of a domain, 215, and of a server, 645, both recorded with no cycle), the owner said: "yes expenses un assigned to cycles should be taken from business money like from the 4 partners shares right ? not recorded against all cycles, that makes more sense right ?" **This brings back the 2026-10-11 rule below and replaces the 2026-11-08 one** ("investors pay for every cost too"). The table "Settled while building it (L7…)" further down applies again as written; what was built since then changes only what is listed here.

| Question | Rule | Mark |
|---|---|---|
| A cycle's figures | An operating expense with no cycle is in none of them: not its expenses, profit, ROI, settlement, cost lines, Analytics cycle profitability or the profit a partner may take early. A cycle with nothing sold and nothing charged to it shows 0 or a dash. | DECIDED |
| The business's figures | Counted once, the day it was recorded, in the dashboard's and P&L's net profit and in cash, as before. A payout taking a partner's share is neither income nor expense. | DECIDED |
| Who pays | The core partners active on the cost's day, equally, the shares fixed once and stored (`running_cost_shares`). A temporary investor never. | DECIDED |
| When | Out of each one's next payout, on its own line, oldest cost first, as far as the payout goes; the rest waits for the one after. Reversing the settlement puts it back to waiting. | DECIDED |
| A cost investors should bear too | Recorded **on that cycle** (fuel or packaging for one shipment), as was always possible. The expense form says what leaving the cycle empty means, in both languages. | DECIDED |
| What his payout covers | His payout after everything already off it: profit and capital he took early, what he owes from before, and on a remainder's settlement the capital that never arrived. The running costs come off **before** what he leaves in a remainder or in his running account. | GUESS |
| Profit taken early | A core partner's room is lowered by **all** his waiting shares, on every cycle he has profit on (as what he owes from an earlier payout is): his share of the profit collected − taken − owed − waiting costs, never below 0. The card says how much is kept back. An investor's room, and anyone's room to take **capital** back early, do not change. | DECIDED for the profit; GUESS that it is the whole waiting sum on each cycle, and that capital is left alone |
| Costs shared to cycles before this (2026-11-08 to 2026-12-22) | A part (`running_cost_allocations`) on a cycle **being settled, settled or closed** is history: it stays inside that settlement and the partners never pay it. A part on any other cycle **stops counting at once** — every reader ignores it — and is deleted by the next write that matters (a cost with no cycle recorded or undone, a cycle changing status, a settlement approved, paid or reversed, a partner joining or leaving). It is always gone before its cycle settles, so it cannot come back as history. No migration and no data script. | GUESS on the mechanism |
| A cost partly on a settled cycle | The partners pay the cost less that cycle's part, shared by the same people the stored shares name. That settlement reversed: its part is the partners' too, and stays theirs when the cycle settles again. | GUESS |
| A part on a cancelled cycle | No settlement took it, so the partners pay it. | GUESS |
| A draft calculated before this | With a shared part in its figures it is refused at approval (`SETTLEMENT_STALE_COSTS`); calculated again it has none. An approved one keeps what was agreed. | GUESS |
| Leftovers that already carried a shared cost | A move of leftovers recorded before this that took part of a shared cost with it stays as it was recorded (it nets to nothing between the two cycles). New moves have none to carry. | GUESS, OPEN |
| An investor already paid out under the old rule | His figures stay as frozen: he bore his part then. | GUESS |
| Undoing a cost | Refused while a payout holds a share of it (`RUNNING_COST_CHARGED`) or a settled cycle bore part of it (`RUNNING_COST_SETTLED`), naming the cycles. | as before |
| "Paid by" a partner (§9) | He is credited the whole amount; the cost is shared by all of them like any other. | as before |
| Watching for it | `check-data` 22 allows for a settled cycle's part; 22.6: nobody but a core partner of that cycle is charged; 30: parts never more than the cost; 30.3: a settled cycle's parts are what its settlement took. | |

**IN FORCE AGAIN since 2026-12-22 (above; it was superseded from 2026-11-08 to then) — DECIDED 2026-10-11 (owner): general running costs are the three core partners', equally, and come out of
their payouts.** *Built 2026-10-12 (L7): API, screens, unit, component and browser tests (99-running-costs, 34 TC-INV-59..64, 79 TC-RP-10).* An expense recorded with no cycle (rent, salaries, utilities…) is shared equally by
the active core partners; temporary investors never share it. It does **not** change any cycle's profit — that stays
the shipment's own. Instead, when a settlement is paid out, each core partner's third of the running costs recorded
since they were last charged is taken from his payout, on its own line. Each cost is charged once and records which
payout took it; what a payout cannot cover carries to the next one; reversing the settlement puts its running costs
back to waiting. They live on the Partners page as **Running costs**: what was spent, what has been taken from
payouts, what is still waiting.

**SUPERSEDED 2026-12-22 (owner; see "a cost with no cycle is the business's" above). The whole table below is history, kept for the cycles settled under it — was DECIDED 2026-11-08 (owner) — investors pay for every cost too; built 2026-11-08 on `feature/costs-to-selling-cycle`, details GUESSED where marked.** "No investor has to pay for everything as well, fuel, packaging etc... its all one process" and "there will be expenses not attached to a cycle lets say rent". **This replaces the 2026-10-11 rule above** (partners-only, from payouts): nothing is taken from a payout for running costs any more; settlements paid that way keep their `RUNNING_COSTS` lines as history.

| Question | Rule | Why |
|---|---|---|
| What a running cost is | Unchanged: an operating expense recorded with **no cycle** (rent, salaries, fuel, packaging…), not itself a reversal (`isRunningCostEntry`). The expense form does not change. | Owner: some expenses are not attached to a cycle. |
| Where it goes | **Shared to the cycles running on the day it is dated** — every cycle **from the moment its goods are paid for** (its order confirmed: Preparing) through shipping, arrival and selling, until its settlement is approved — in equal parts to the piastre, the odd piastres on the last cycle (the one paid for latest; ties by created, then id). A cycle running at any moment of that Cairo day counts. A cycle settled, closed or cancelled since takes nothing more. Stored (`running_cost_allocations`) and, **once any cycle holding a part is being settled, settled, closed or cancelled, never moved**. Until then a cycle whose goods are paid for *later that same day* (or, for a cost that waited, on the same soonest day) takes its part too: the parts are split again over every cycle that ran that day, so the split no longer depends on the hour the cost was typed in — **fixed 2026-11-09** (it had stayed wholly on the cycles running at the moment it was recorded; reading of "a cycle running at any moment of that Cairo day counts", GUESS on the mechanism). A draft settlement whose part changed is refused at approval (`SETTLEMENT_STALE_COSTS`) and calculated again. A part of nothing is no part (a piastre over two cycles goes whole to the last). | Owner 2026-11-08: "a cost is shared the moment we pay for the goods from china or uae, not when we start selling"; "preparing is correct"; split "equally". **DECIDED.** |
| Which day | **The day it is dated** (`occurred_on`; the Cairo day entered for an old row with none) — **DECIDED** (owner 2026-11-08: "by day its dated, we need to know when statuses moved"). Each cycle's status history is kept by the database (`cycle_status_changes`, a trigger on every insert and status change, whatever path made it); cycles from before 2026-11-08 have their past filled in from the audit log (transitions; a settlement approved → Settlement, paid → Closed, reversed → Selling), and where nothing was recorded, their status now since they were created. | So a rent entered late still lands on the cycles that ran that day. |
| None running that day | It goes to the **next cycle(s) whose goods were paid for after that day** — those that entered a running status on the soonest such day, not settled now. With none yet, it **waits**, and the next cycle to enter a running status takes it (also when a settlement is reversed, or any is calculated). **GUESS:** a cycle that ran that day but is settled, closed or cancelled since takes nothing; the others running that day do, or, with none, the next one paid for after. | |
| On the cycle | A cost like one charged to it: inside its expenses and profit, a `shared` line by category in the settlement's cost breakdown, in Analytics' cycle profitability and in what a partner may take early (profit draws read the settlement's projection). Every participant, investors included, bears it by share. Not part of the cycle's cost to fund (§18: goods, shipping, charges). | Rule 11: one reading for settlement, Analytics and profit draws. |
| The business's profit | Counted once, as the operating expense it always was (dashboard, P&L). | It is one expense. |
| A cycle being settled | Takes no new cost from approval on. A draft calculated before a cost was shared to it — or before one was undone — is refused at approval (`SETTLEMENT_STALE_COSTS`): calculate again. | The split is agreed at approval (§8 funding lock). |
| Undoing a cost | Takes its parts off the cycles — refused while any of them is being settled, settled, closed or cancelled (`RUNNING_COST_SETTLED`, naming the cycles): reverse that settlement first. An undone cost is never shared again. | History is not rewritten. |
| Taken the old way | A cost a payout already took (a standing `running_cost_charges` row, before 2026-11-08) is never shared again. Production had none standing (checked 2026-11-08). | Never charged twice. |
| The Partners page | **Running costs**: spent by category, shared to which cycles (each one's part), what waits for a selling cycle, and what payouts took the old way (history). No per-partner shares. | |

**DECIDED 2026-10-11 (owner) — a payout explains itself.** *Built 2026-10-12 (L7), as above.* The settlement screen (before approving),
and each partner's payout history, break the money down line by line: revenue; cost of the goods sold; each cycle
cost by kind (extra freight, customs, goods lost on the way, exchange difference on repaying friends, other charges
to the cycle); the investor's fee; the cycle's profit and this partner's share; capital back; his share of running
costs; what he was paid. No lump "expenses" line.

Settled while building it (L7, autonomous run 2026-10-12) — **guesses, each OPEN until the owner confirms**:

| Question | Guess built | Why |
|---|---|---|
| What a running cost is | An operating expense through the one definition (`operatingExpenseEgp`) recorded with **no cycle**, that is not itself a reversal; counted net of its reversal, so a reversed cost owes nothing. An old free-text expense with no cycle counts too. A cost charged to a cycle is that cycle's, inside its profit — never a running cost. | One definition (rule 11); §9 already says an entry with no cycle is a general cost. |
| Who shares it | **Revised 2026-10-12 after the alignment review — guess, OPEN.** Each running cost's shares are **fixed once**, over the core partners active on the cost's own day (`occurred_on`, else the Cairo day it was entered): a partner whose partner record is active, whose login is a core partner and active, and who had joined (his partner record's day) by then. A partner's share of a cost **never changes afterwards**. A temporary investor never shares, nor does a core partner's own money put in as an investor on a cycle — only his core-partner line is charged. His share comes out of the next payout **he** receives, from whichever cycle; a partner not on the cycle being paid waits for his own. | No one ever pays more than his own share, silently or otherwise. |
| His share, and the odd piastre | Each cost is split on its own, among that day's partners: every share rounded **down** to the piastre, the residual to the partner of that day who **joined last** (partner record oldest first, then id), so 100 is 33.33 / 33.33 / 33.34. The shares are stored (`running_cost_shares`), once. The Partners page names who takes the odd piastre on today's costs. | Working rules §10: rounding must never decide silently; mirrors "Split equally". |
| Which costs, in what order | Every running cost recorded by the time Mark paid is pressed and not yet charged to him, whatever day it was spent, **oldest first** (the day spent — `occurred_on`, else the Cairo day entered — then id). | "Since they were last charged" read as "not yet charged". |
| What caps it | His payout on that settlement: capital back + his profit share + any investors' fee he receives. **Capital counts**, so running costs can come out of capital handed back. A payout of nothing, or a loss, takes nothing; the rest waits. | "Capped at what his payout can cover"; a payout is capital and profit together (§8). |
| Charged once | A row per (cost, settlement, partner, amount) — `running_cost_charges`. What stands against a cost never exceeds it; check-data 22–22.3 watch for it. Two payouts at the same moment take turns (an advisory lock), and the second click on one Mark paid is refused. | The recommended shape. |
| What Mark paid leaves behind | The audit row of the payout (`PAY`) records `runningCostsCharged`: each charge's cost, partner and amount. A participant whose net payout comes to exactly zero — his running costs took all of it — is handed nothing, so **no payout row is written** for him; his `RUNNING_COSTS` line and his `running_cost_share` row still say what was taken. | The ledger records money that moved; the audit says what the payout took. |
| On the settlement | One `RUNNING_COSTS` line per charged partner, negative; what he is paid is the sum of the payable lines. | So the settlement's own lines say what he received. |
| In the ledger | The payout row (`settlement`) carries the cash actually handed over — net of his share. Beside it, a `running_cost_share` row (INFLOW, the settlement's cycle, pointing at the settlement) records the deduction. That category is in `CAPITALISED_CATEGORIES` and `NOT_CASH_CATEGORIES` (`common/ledger-categories.ts`): not income, not an expense — the cost was an expense the day it was recorded — and not cash. It cannot be typed by hand, and cannot be reversed on its own. | Cash and the partners' records agree; nothing counted twice. |
| Reversing the settlement | Mirrors the payout rows and the `running_cost_share` rows, and marks its charges released (`released_at`) — the rows stay. Those costs are waiting again and the next payout takes them. | §8: reversing puts its running costs back to waiting; §9: history is never rewritten. |
| Reversing a cost already taken from a payout | Refused (`RUNNING_COST_CHARGED`, naming the cycle) until the settlement that took it is reversed. | He was paid less for it; like a cost on a closed cycle (§9). |
| Before it is paid | Draft and approved settlements show what paying **today** would take, through the very plan Mark paid runs, marked "If paid today". Two approved settlements can both show the same waiting costs; whichever is paid first takes them. | The settlement screen explains the payout before approving (§8). |
| When the core partners change | **Revised 2026-10-12 (alignment review) — guess, OPEN.** A partner who **leaves** keeps owing his fixed share of every cost of his time; it is never moved onto the others. He is no longer charged from payouts (only an active core partner is), so his part **stays waiting**, shown on the Partners page as his, marked as no longer a partner. A partner who **joins** after a cost's day owes nothing of it. Two edges, stated: (1) the shares are stored the first time a cost is seen with write access — when it is recorded, or at the next Mark paid for costs recorded before this rule — over the partners active at that moment who had joined by the cost's day; nobody records when a partner left, so a partner who left before that moment is not among them. (2) A cost dated before any partner had joined (typed in from old books) is shared by all the active partners, rather than owed by nobody. How a leaving partner settles what he still owes is the owner's call. | The owner's rule as the review read it: a leaving partner's part is his, and nobody pays more than his share. |
| The Partners page | A **Running costs** section with a period picker (this month, this quarter — the default, in Cairo — last quarter, this year, all time): spent by category, taken from payouts, still waiting, each core partner's share / taken / waiting, the partner who takes the odd piastre, and what waits in all across every period. A period is the days the costs were **spent**; "taken" counts what payouts have taken of those costs, whenever. The totals row's new **Running costs** is what payouts have taken from the core partners so far, all time. | §8. |
| A payout explains itself | Calculating a settlement keeps its costs line by line (`settlements.cost_breakdown`), from the same rows the projection subtracts, adding up to its expenses exactly: each cycle-charged category (extra freight, customs, any other), goods lost on the way, the exchange difference on repaying friends, refunds and other income as gains. The settlement card drops the lump "Expenses"; under the participants each one's lines read: share of the cycle profit (%), investor's fee taken or received, capital back, share of running costs (period), paid. The Partners page lists each person's payouts with the same lines, read from the same settlement. Leftovers moved out are a note beside the figures (at cost: no profit, no loss), read live. A settlement calculated before this has no itemised costs and says so in one line until recalculated. | §8: no lump "expenses" line; every figure from the settlement's own projection. |

**Reversing a settlement writes balancing entries and reopens the cycle.** It
never rewrites history. A reason is required. Since 2026-12-24 (owner, mockup 20-0)
the dialog says first what it does: a paid settlement's payouts go back, what was
left in comes off the accounts, the cycle is selling again; one not yet paid only stops.

**Paying out is not a cycle expense.** It distributes profit already earned;
counting it as a cost re-charges the cycle for its own success.

**DECIDED 2026-10-10 — a cycle settles only once every unit is accounted for.**
*Built 2026-10-11 (B3).* Every unit ordered must be received into stock or marked lost before
the cycle can move to settlement or a settlement can be approved, by any route.
Goods still on the way make the cycle's profit a guess. A cycle with nothing
ordered has nothing to account for.
Pieces marked missing (§1, 2026-12-30) are not accounted for. The move to settlement offers, when they are all
that is left, to count them as lost and settle, or to wait; money paid for them later is still recorded on the cycle (§6).

**DECIDED 2026-10-18 (owner) — nor while any of its units are out at shops as
samples** (`CYCLE_HAS_SAMPLES_OUT`, naming the units and the shops; §4 "Samples at
shops"). Units at shops count as unsold stock in every unsold figure.

### The wizard ends at the shipping; funding is asked for on the cycle page, and locks at approval — owner 2026-10-18

**DECIDED (owner, 2026-10-18):**

- **The new-cycle wizard has three steps** — Cycle info, Purchase order, Shipping leg.
  The Funding step is gone. Finishing the shipping step saves the legs, moves the
  cycle as far as its dates allow (§1, unchanged) and opens the cycle's details page.
  The cycle is created exactly as before: every active core partner on it with a
  contribution of 0 (§8 above).
- **A funding note on the cycle page.** While settling the cycle would be refused for
  want of a basis to split its profit on (`CYCLE_NOT_FUNDED`), an amber note near the
  top says "Funding not entered yet — needed to settle this cycle", with three actions:
  **Split equally** (the page's existing split), **Enter amounts** (each participant's
  contribution, edited in place on the Participants card) and **Paid by a lender** (the
  existing "a friend paid the supplier" form, §18). If a lender paid part and the
  partners nothing, it reads "A lender paid X of Y; enter the partners' share for the
  rest, or the settlement will be refused". It goes once the partners put money in, and
  never shows on a closed or cancelled cycle. (Until 2026-10-19 it also went once a
  lender paid the whole cost to fund; now it stays and asks who repays him — §18, "The
  partners repay the friend", for its wording.)
- **Funding locks once the settlement is approved.** From an APPROVED or PAID settlement,
  or a CLOSED cycle, a contribution or custom split cannot be edited (Split equally
  included), a participant cannot be added, and a friend's payment cannot be recorded or
  removed: `FUNDING_LOCKED_AFTER_SETTLEMENT`, naming why (`reason`: `SETTLEMENT_APPROVED`,
  `SETTLEMENT_PAID`, `CYCLE_CLOSED`). Reversing the settlement unlocks it (the cycle goes
  back to Selling). One definition, `apps/api/src/common/funding-lock.ts`; the cycle's
  `fundingLock` carries the reason to the page, whose controls stay visible, switched
  off, with the reason beside them.

**GUESSES (2026-10-18, built; open until the owner confirms):**

| Question | Guess built | Why |
|---|---|---|
| When the note shows | Exactly when settling would refuse: `profitBasis` on the landed-cost totals is `NONE`. That is `profitBasisOf` (settlement-math.ts) — the function the settlement's split itself branches on — over the participants (until 2026-10-19 also `fundingFor`'s `fundedByLenders`, removed with the `LENDERS` basis). A custom split on every participant is a basis, so no note — except the default equal split with nothing put in (2026-12-16), which is not. Hidden too while funding is locked. | One definition (CLAUDE.md §11): the note and the refusal can never disagree. |
| "Paid by a lender" with one order / several | One order: the form opens on it. Several: the order picker, nothing preselected. | The owner's rule. |
| Its prefilled amount | What friends may still pay of the cycle, the API's own `availableEgp` (the cap it enforces). In pounds as is; in another currency divided by the rate shown, **rounded down** to the piastre, so it is never above the cap. It follows the currency and rate until he types an amount; a typed amount is never overwritten. | Reuse the server's figure; never a second formula for the cap. In a foreign currency the rounded-down amount can leave a few piastres unfunded, so the note may stay with the partial text — the partners split those, or the amount is typed. |
| "Enter amounts" | There was no per-participant editing on the cycle page (only the wizard's Funding step had it), so it moved there: an **Edit amounts** button on the Participants card, the note's action opens it and scrolls to it. Save writes only what changed. *Since 2026-10-26: "Enter amounts" in the Funding card's Contributions, opening the same form in a dialog (below, "one Funding card").* | The smallest flow, on the screen where the person is. |
| Adding an investor | On the cycle page's existing Add participant (the wizard's own add-investor box went with the step). | Already there. |
| A closed cycle, adding a participant | Keeps its older refusal, `CYCLE_CLOSED_NO_PARTICIPANTS`; every other locked path says `FUNDING_LOCKED_AFTER_SETTLEMENT`. | Unchanged code for an unchanged case. |
| A friend's payment on a cycle in Settlement or Closed | Still `CYCLE_CLOSED_FOR_FINANCING` (unchanged, checked first); the lock catches what that misses — an approved settlement on a cycle not marked Settlement. Removing one, which had no status check at all, is now refused from approval on. | Removing one after the payout changed the basis the profit was split on. |
| A draft settlement calculated before funding changed | **Approval refuses it** (`SETTLEMENT_STALE_FUNDING`) when, since the draft's `calculatedAt`, a participant was added or edited (`createdAt`/`updatedAt`) or a friend's payment recorded or removed (`createdAt`/`removedAt`). Calculating again replaces the draft, as it always has. Nothing is marked or deleted when funding changes. | The smallest correct option: the settlement flow already supersedes drafts on recalculation; approval is the one moment a stale split would become agreed. An edit that writes the same value still counts as a change (re-calculate). |
| The wizard's other figures | The wizard's funded-versus-cost line, its "Cycle cost" and its Split equally are gone with the step (§18's rows above that name them describe the cycle page now). | — |


---

**What a partner has earned so far, on the Partners page — faster, same figures (2026-10-21).** The accrued profit
is still each open cycle's settlement projection (`project`), but only for the cycles where something can have moved
the profit — a sale or return on their stock, a ledger row in a category the projection reads, goods lost on the way, a
repayment to a friend (`cyclesWithProfitActivity`, beside `project`, which must name any new input). Every other open
cycle projects exactly zero, and is no longer asked. 6 s → 0.2 s with 200 open cycles.

**The Settlement button carries its cycle — built 2026-10-20 (owner 2026-10-19).** The Settlement button on a cycle's
page opens Partners → Settlements with that cycle already chosen in the Calculate picker
(`/partners?view=settlements&cycle=<id>`). The choice lives in the address, so a refresh keeps it; a cycle picked on
the tab replaces the address's; an address naming a cycle that is not in the list picks nothing (Calculate stays
disabled) rather than a blank picker.

**Calculate and Approve no longer race — fixed 2026-10-20** (seen 2026-10-11, L1). Approving a draft while a
recalculation replaced it answered 500 (Prisma P2025). Both now take the cycle's lock (`lockCycle`), so they run one
after the other: an Approve that waited finds its draft gone (`notFound('settlement')`) or already approved
(`ONLY_DRAFT_APPROVABLE`); a Calculate that waited for an Approve is refused `SETTLEMENT_LOCKED`. TC-SET-17.


### A running account per partner — DECIDED 2026-10-25 (owner: "a great idea an account"), built 2026-10-25 (phases 1 and 2), live 2026-10-26 (migration `20261025100000_partner_running_accounts`), details GUESSED
Funding a cycle starts before anyone has contributed: partners pay suppliers from their own pockets, in different
amounts, and sometimes want to fund from profit instead of cash. Decided: each partner has a running account — his
advances ("paid so far") and payouts left in add to it, contributions and withdrawals take from it — and cycle
contributions are drawn from those accounts. Also decided (owner, 2026-10-25: "equal thirds, no negative, paid
straight to supplier"): contributions default to **equal thirds**; an account **never goes negative** (no
contributing from profit yet to come — phase 3 is dropped); an advance is **paid straight to a supplier**, not cash in
the business, so cash on hand does not move.

**The old example no longer holds.** The Next up item's example (Shady advanced 1,000, Fares 400, the owner 600; equal
thirds of 2,000 leave Shady +333.33 and Fares **−266.67**) is now **refused**: Fares's third (666.67) is more than his
400, so the contribution is refused `ACCOUNT_BALANCE_TOO_LOW` naming the 266.67 short — he records it as a payment
first (in practice, what he settles with Shady), then the thirds go through.

**Built 2026-10-25** (branch `agent-partner-accounts`; API, office screens, Postgres and unit tests; e2e written, not
run — owner said not for now):

- **The balance** — one definition, `apps/api/src/common/partner-account.ts` (`accountBalances`, `balanceOf`): the
  standing movements of his account, + advances, + payouts left in, − contributions, − withdrawals. The Partners page,
  the cycle's funding panel, every check below and a settlement's reversal read it there. *Since 2026-10-26 it is
  split into pots, and each check reads the pot it may draw — see "Each cycle's funding is its own" below.*
- **An advance** (`POST /partner-accounts/:partnerUserId/advances`): a cycle, an amount above zero, the currency he
  paid in and that day's rate (required for any currency but EGP; the page's rate only prefills), the day he paid (not
  in the future), a note. Refused on a cycle in Settlement, Closed or Cancelled (`CYCLE_CLOSED_FOR_ACCOUNTS`) or once
  its funding is locked (`FUNDING_LOCKED_AFTER_SETTLEMENT`, §8 2026-10-18).
- **Paid so far, by whom** and **the funding target** (`GET /cycles/:id/account-funding`, `PUT
  /cycles/:id/funding-target`): the cycle page's Funding panel says "1,600.00 USD of 2,000.00 USD paid so far" with a
  bar, then each partner's payments. The target is optional, in a currency at a rate; cleared with `amount: null`.
- **Contributing from the accounts** (`POST /cycles/:id/account-contributions`): a total, split equally among the
  cycle's core partners (the default), or one amount per partner. All or nothing: one account short refuses the lot
  (`ACCOUNT_BALANCE_TOO_LOW`, with `partner`, `balance`, `amount`, `short`). Each share raises that partner's
  contribution and posts the same `contribution` ledger row an entered contribution always has.
- **Paying a shipping payment from the accounts** (2027-01-01, owner): a handover's freight can be paid from two, three or
  any of the accounts in equal parts (§2). It is a contribution from each account and the freight paid, in one step: the
  same rows as doing the two by hand, both dated the day it was paid. Equal shares count it like any contribution, and the
  profit shares do not move. One definition draws from an account, `apps/api/src/common/account-contribution.ts`.
- **Money taken out** (`POST /partner-accounts/:partnerUserId/withdrawals`): never more than the account holds.
- **A mistake** (`POST /partner-accounts/:partnerUserId/movements/:id/reverse`): once, with a reason; the row stays,
  marked reversed. Never when it would leave the account below zero; a contribution reversed comes back to the account
  and out of the cycle (a `contribution` OUTFLOW).
- **Phase 2 — a payout left in**: Mark paid takes `leaveInPartnerUserIds`; each named core partner's net payout goes
  into his account (`PAYOUT_LEFT_IN`). Reversing the settlement takes it back out — refused while that would leave
  his account below zero. On screen since 2026-12-24 (owner, mockup 23-0): "Pay out" lists everyone the settlement pays
  with what they are handed (the breakdown's own figure, after what a remainder keeps), each core partner either takes
  it or leaves it, and the foot says what leaves the business and what stays in running accounts. An investor is listed
  and always takes it. A payout of nothing or less offers no choice. A refusal is said in that dialog.
- **Who**: core partners only, every endpoint (`PARTNER_ACCOUNT_ROLES`).
- **An expense he paid** (2026-10-27, branch `feature/expense-paid-by`, not shipped): a business expense paid from his
  own pocket credits his account (`EXPENSE_PAID`, + his balance, untied money); it comes out only by reversing the
  expense in the ledger. See §9 "Paid by" on an expense.
- **Who owes whom between us**: does not fall out of the balances. With no negative account, nobody owes another
  partner through the accounts; a positive balance is the partners' money the business holds for him. Settling
  between partners stays outside the system.

| Question | Guess built | Why |
|---|---|---|
| What an account movement is in the ledger (CLAUDE.md §11) | **Nothing.** No movement is a ledger row: not cash, not income, not an expense. The cash event is the contribution — his money entering the cycle — which posts the `contribution` INFLOW it always has; the supplier's purchase OUTFLOW at receipt is matched by it, exactly as when partners paid suppliers and entered their contributions before accounts existed. Cash on hand, the P&L, the dashboard and each cycle's profitability are unchanged by an advance or a withdrawal (tested). | "Paid straight to supplier … cash on hand does not move." |
| A payout left in, in cash | The settlement's payout row stands as written — the business paid him — and his account holds it. The account is his money, not the business's cash, so while it sits there cash on hand reads as if he took it; drawing it into a cycle posts the contribution inflow as any contribution. OPEN: if the owner wants cash on hand to keep payouts left in, the payout and the contribution both need a different row. | One reading of every account movement: none is cash. |
| A withdrawal, in cash | No ledger row: the money is his, held outside the business's cash (above). | Same reading. |
| Entering a contribution by hand | Still possible (Split equally, Enter amounts, Add participant): money he put in from his pocket for that cycle, which never touches his account. The panel's Contribute is the way through the accounts. OPEN: whether every contribution must come through an account. | Production's cycle already has contributions with no accounts; refusing them would strand it. |
| Equal shares | Among the cycle's core partners on it, in the order they joined it, each rounded down to the piastre, the last taking the residual (333.33 / 333.33 / 333.34 of 1,000) — the same rule as Split equally. A share that rounds to zero is skipped. A total of zero or less is refused. | CLAUDE.md §10. |
| Who an account is | A core partner with a partner record. An investor, or anyone else, has none (`NOT_FOUND`, `partner`). | "Per partner." |
| Recording for another partner | Any core partner may record an advance, a withdrawal or a reversal on any partner's account, as the office enters every partner's records today. A movement is only reachable under its own partner's address (another partner's is `NOT_FOUND`). | One person keeps the books. |
| An advance on someone not on the cycle | Allowed: advances only track who paid. Contributing needs him on the cycle (`PARTNER_NOT_ON_CYCLE`). | "Advances only track who paid." |
| A target's progress in its currency | An advance paid in the target's currency counts at face value; any other counts its pounds at the target's rate. | "1,600 of 2,000" should read in dollars when they paid in dollars. |
| When a cycle stops taking any of it | Settlement, Closed, Cancelled, or once the settlement is approved — as for a friend's payment (§18). | Its funding is agreed. |
| Two writers at once | Each account is locked (its partner row) for the transaction, cycle first, then accounts in one order; two withdrawals of 600 against 700 cannot both pass. | Doubles are the second-time bug. |
| A contribution lowered by hand, then its account entry reversed | Refused (`CONTRIBUTION_ALREADY_LOWERED`): the contribution would go below zero. | Never a negative contribution. |
| Dates | Today in Cairo when left out; never later. | §7a. |

### Each cycle's funding is its own — DECIDED 2026-10-26 (owner: "each cycle has its own funding"), details GUESSED, live 2026-10-26 (`b8ab447`)
Found in production: CYC-2026-0001's own "paid so far" was empty, yet its Contribute form offered Abdallah 50,775 —
the advance he paid for CYC-2026-0002. **Decided:** an advance funds **only the cycle it was recorded on**; money tied
to no cycle (a payout left in) funds any cycle; the figure a cycle's form shows and checks is what **that cycle** can
draw, never the whole account.

Built (one definition, `apps/api/src/common/partner-account.ts`, `potsOf` — the balance is unchanged, only split):

- **His account is split into pots.** *A cycle's pot*: his standing advances on that cycle less what his contributions
  to that cycle drew from them. *Untied money*: payouts left in, less money taken out, less what contributions drew
  beyond their own cycle's advances. The pots add up to the balance exactly.
- **What a cycle can draw** (`GET /cycles/:id/account-funding` → `availableEgp` per partner): its own pot + untied
  money. The panel's "For this cycle" column and its shortfalls read it; his advances for other cycles are shown under it
  ("+ 50,775.00 EGP paid for other cycles"), never offered. The response also carries `ownAdvancesEgp`, `untiedEgp`,
  `elsewhereEgp` and the whole `balanceEgp`.
- **The server refuses** a contribution needing another cycle's advance, whatever the client sends (it names no pot;
  the server decides): `ACCOUNT_MONEY_FOR_OTHER_CYCLE` (`partner`, `cycle`, `available`, `elsewhere`, `amount`,
  `short`). With nothing held elsewhere it is the old `ACCOUNT_BALANCE_TOO_LOW`, its `balance` now what the cycle can
  draw.
- **The Partners page** still shows the whole balance, and under the figures the pots: "Tied to no cycle: … · For
  CYC-2026-0002: …".
- **Data check** 28.6 (`scripts/check-data.sh`; was 27.3, which the branches' check also used): a partner whose untied money is below zero — a contribution that drew
  another cycle's advance before this rule. **Production:** from the facts read on 2026-10-26 (Abdallah's 50,775 and
  Shady's 10,000 on CYC-2026-0002, nothing contributed through an account on CYC-2026-0001) no contribution drew another
  cycle's advance; run the check after deploying to confirm it reads 0.

| Question | Guess built | Why |
|---|---|---|
| Which pot a contribution draws | **Its own cycle's advances first, untied money for the rest.** Read from the standing movements as they are now, not in time order: per cycle, min(advances, contributions) came from its pot, the excess from untied money. So an advance recorded *after* a contribution that took untied money counts as having funded it, and frees that untied money. No column records the pot. | The smallest consistent rule; one sum, no stored state to drift. |
| A withdrawal | **Untied money only** (`ACCOUNT_MONEY_TIED_TO_CYCLES` with `available`, `tied`, `amount`). An advance paid a supplier for a cycle's goods; it is not cash to take out. | "Each cycle has its own funding." |
| Reversing an advance | Only while **its cycle's pot** still holds it (`ADVANCE_ALREADY_DRAWN` with `drawn`, `cycle`): reverse the contribution it funded first. Other cycles and untied money are never touched. Was: refused only if the whole account would go negative. | Never negative, per pot. |
| Reversing a settlement whose payout was left in | Takes the payout back from **untied money only** (`ACCOUNT_MONEY_TIED_TO_CYCLES`). | A payout left in is untied money. |
| A payout left in that names its cycle | Its `cycle_id` is the settled cycle it came from; it is **untied** all the same. | Owner: "only money tied to no cycle (a payout left in) funds any cycle". |
| Untied money below zero (records from before the rule) | Offers nothing; no cycle's pot is reduced to cover it. Check 28.6 finds it. | Do not let old data move new money. |
| OPEN: an advance left undrawn on a cycle that is settled, closed or cancelled | **Stays that cycle's** — stranded: no other cycle can draw it and it cannot be taken out. Shown on the Partners page as that cycle's pot. Whether it should then become untied is for the owner. Not in production today: CYC-2026-0001's one leftover advance (Abdallah's 10,000, paid beyond his 55,000 share) was untied by the owner's word on 2026-10-28 — money paid beyond a partner's share of a cycle is owed back to him as untied money. | Build for what exists. |

### The cycle page's money-in is one Funding card — DECIDED 2026-10-26 (owner, from a rendered sample: "build it like this"), details GUESSED, live 2026-10-26 (`105bd6b`; below the Shipment card since `8d0447a`)
One card replaces the Participants card and the separate funding panel (`components/cycles/funding-card.tsx`). A
re-arrangement of controls that existed — no new money rule; every server rule and refusal stands. Top to bottom:

1. **Target and paid so far.** "Target X" (set/changed where it was), "N paid so far · M to go" with the bar (no target:
   "N paid so far", no bar). "Paid so far on this cycle": one row per core partner — what he paid here, the day (or "N
   payments"), and **into capital**; a partner with nothing shows "—". "+ Record what I paid" (the advance dialog).
2. **Contributions.** Each core partner's equal share, "from his advances" (what this cycle can draw for him — its own
   pot and untied money, `availableEgp`), and a pill: "covered · N left over" or "N short". "Contribute equal thirds"
   (the accounts' contribute, now in a dialog: equal shares of a total, the server's all-or-nothing check), "Enter
   amounts" (`amounts-form.tsx`, in a dialog) and "Split equally" (by hand, unchanged). An investor keeps his own row.
   The "share of repaying the friend" line (§18) sits under the rows.
3. **Profit split and who is on the cycle.** "Equal thirds (33.33 / 33.33 / 33.34)", "By contribution (…)", "Agreed
   split (…)" or "nothing put in yet, so settling is refused"; "Change split"; "On this cycle: …"; "+ Add investor" (the
   old Add participant form, opening on the investor type; a core partner can still be chosen).

The funding note is one line at the card's top (its "friend paid — repay him" wording and §18's rule unchanged), with
"Paid by a lender" beside it; Split equally and Enter amounts are in section 2 just below. Locked (approved, paid,
closed): every control off, the reason at the top and on each control. A cycle in Settlement, Closed or Cancelled but
not locked: the accounts' controls (record, contribute, target) off with the accounts' reason; entering by hand stays.

| Question | Guess built | Why |
|---|---|---|
| What the equal shares are of | The **target in pounds** when one is set and not below the cost to fund; otherwise the **cost to fund** (`fundingFor`, the figure Split equally divides). Investors' money off first. `equalShares`, the last partner taking the odd piastre; nothing to fund gives every share zero (no pill). One definition: `contributionShares` in `common/partner-account.ts`, read by `GET /cycles/:id/account-funding` (`shares`, each partner's `shareEgp`/`stillToGiveEgp`/`coverEgp`). | The owner's sample: thirds of the 120,000 target (40,000 each). A target below the cost would leave part of the cost unshared. |
| Covered or short | What he **still has to give** (share less what he has already contributed, never below zero) against what this cycle can draw for him. Covered with the difference left over, or short by it. | So a partner who has already put in his share reads covered, not short. |
| "Into capital" | Of what he paid **on this cycle**, how much his contributions **to this cycle** drew from it: min(advances, contributions from the account) — the pots' own split (`potsOf` → `intoCapital`). A contribution entered by hand (Split equally, Enter amounts) draws no advance, so counts nothing here. *Superseded later on 2026-10-26: section 1 is "Put in so far" and into capital is his whole contribution (below, "Put in so far, shares of what was repaid").* | One definition with the pots. |
| "Contribute equal thirds" default | What the partners still have to give of their shares (`shares.stillEgp`), split equally by the server; a typed total is never overwritten. | The sample's button; the server's split is equal. |
| The profit-split line | `profitSplitView` (settlement-math.ts, beside `profitBasisOf`): a split by contribution shown to two places, the last line taking the rounding so it reads 100; a custom split as stored, with the refusal settling would give (partial / not 100) — *since 2026-12-16 a whole custom split reads to two places by largest remainder, so the default thirds read 33.33 / 33.33 / 33.34*. Display only — the settlement's own maths is unchanged. | One reading with the settlement. |
| "Change split" | Every participant's agreed %, adding up to 100, or none ("Split by contribution" clears them); Save waits for one of the two, since settling refuses anything else. Written through each participant's PUT. The server still checks only at settlement (unchanged). *Superseded 2026-10-27: saved whole through `PUT /cycles/:id/split`, checked at save time (below, "Change split saved and checked on the server").* | There was no way to edit a custom % after adding a participant. |
| Who sees the card | Core partners (`partnerAccount.read`), as the panel was; nobody else signs in to the office (LEARNINGS). | — |

### Put in so far, shares of what was repaid, the exchange difference — DECIDED 2026-10-26 (owner), details GUESSED, live 2026-10-26 (`42d2272`)
The owner on production's CYC-2026-0001 (a friend, Ahmad Eraiby, paid it all; the partners repaid him 201,168.99 EGP in
three thirds at 14 / 14.50 / 14.90 and each entered 67,056.33 as his contribution, no advances): "a bit confusing, seeing
funding zero, while each one of us clearly paid 67,056.33 to ahmad"; "it shows we paid 64,460.76, while its 67,056.33 ??";
"it should state as well, the exchange difference". Three changes to the Funding card, display and the
`account-funding` endpoint only — nothing about how money is counted or settled changes.

| Rule | Built | Status |
|---|---|---|
| Section 1 is "Put in so far" | Per partner: his contribution on the cycle + his advances on it **not yet drawn** into a contribution (the cycle's pot, `potsOf`) — a drawn advance is inside the contribution and is never counted twice. One definition, `putInSoFar` (`common/partner-account.ts`). Columns: put in, how it came in (the "into capital" column was folded into put in 2026-12-02, below). Total "N put in so far", or "· M to go" against a target. Cycle 1 reads 201,168.99, 67,056.33 each. | DECIDED |
| How it came in | The contribution splits into drawn from his account (his CONTRIBUTION movements on the cycle: "from his account") and entered directly (the rest). Entered directly on a cycle a friend paid (any standing financing): "repaid Ahmad Eraiby"; otherwise "contributed". An undrawn advance: "paid {day}, not drawn yet", or "N payments, not drawn yet". The amount beside each part only when there is more than one. A contribution lowered by hand below what the account gave reads entered 0. | DECIDED (labels); the wording GUESS |
| The rows read one way — DECIDED 2026-12-02 (owner: "in running account they all got 137.74 like me, so why it looks confusing") | Display only; no figure or rule moved. On CYC-2026-0002 each partner put 65,862.26 into capital, but Shady and Fares read 66,000.00 / 66,007.00 (their tied leftover counted into "Put in") and Abdallah's untied 137.74 was ignored. Now **every row's "Put in" is what went into this cycle's capital** (his contribution) — the separate "Into capital" column is gone, it would always repeat it — and **every partner with money left in his running account gets one line under his name**: "137.74 left in his account · for this cycle" (an advance tied to this cycle, not yet drawn) and/or "· free for any cycle" (untied, `untiedEgp` of the same payload). An investor has no account, so no line. The header total is unchanged (capital + tied undrawn money — the cycle's target progress counts it, DECIDED 2026-10-26); the line under it spells the split so header and rows agree: "Into capital {sum of rows} · {tied leftovers} more left in partners' accounts for this cycle", shown only when something is tied. Untied money is not in the header — it is not this cycle's. | DECIDED (owner); the wording GUESS |
| A target in another currency | Put in, in the target's currency: the contribution at the target's rate, plus the undrawn share of his advances' face value (all of it when nothing is drawn, so an advance in the target's currency still counts at face). | GUESS |
| Shares on a cycle a friend paid | Once the partners have repaid him anything: equal shares of **what they repaid him in pounds** (`repaidOnCycleEgp` — the standing repayments `exchangeDifferenceEgp` reads), investors' money off first, instead of the cost to fund (`shares.basis` `REPAID`). Before any repayment: the cost to fund, as before. A target still wins when set and not below that figure. Covered/short measure against it. Cycle 1: 67,056.33 each, covered, nothing left over. | DECIDED; the target rule GUESS |
| A cycle friends paid only in part | The repaid basis then leaves out the part of the cost no friend paid (on cycle 1 that is 1.41 EGP: cost 193,382.28, his payment 193,380.87). Not handled: the owner's figures for cycle 1 ask for thirds of exactly the repaid sum. | OPEN |
| The exchange difference line | On a cycle with repayments and a difference that is not zero, under the shares: "Exchange difference on repaying Ahmad Eraiby: X EGP (Y each) — a cost to the cycle, taken from its profit; each partner still gets his full contribution back as capital." Negative: "Exchange gain on repaying …: X EGP (Y each) — the rate fell since he paid, so it adds to the cycle's profit; …", the figure shown without a minus. The figure is `exchangeDifferenceEgp` (`common/lender-debt.ts`) — the one settlement, cycle profit and the dashboard read. | DECIDED |
| Each partner's part of it | **By the profit split**, not plain thirds: settlement takes the difference off the cycle's profit before splitting it, so each one's part is `profitShareOf` (settlement-math.ts) — `distributeCycleProfit`'s own split of that amount, by contribution or the agreed percentages, before investors' fees. Equal contributions give equal parts ("each"); otherwise each name and amount. No basis (`CYCLE_NOT_FUNDED`, a partial or off-100 split): the figure alone. An investor bears his part too and is listed. | GUESS (follows the settlement's arithmetic) |
| Cycle 1's figure | Rebuilt from the figures above (AED 13,905.69 at 13.9066; dirham thirds of 4,635.23 repaid at 14 / 14.50 / 14.90) the reader gives **7,788.12** (201,168.99 repaid − his 193,380.87), 2,596.04 each. 7,786.71 is repaid − the cycle's cost (193,382.28), which is not how settlement counts it; production's stored repayments decide what the card shows there. Confirmed 2026-10-26: production's correction of 23 Oct recorded 7,788.12 (its rehearsal and run reports); 7,786.71 was a miscount in the chat. | DECIDED |
| Arabic | The new strings are the agent's wording, for the owner to correct. | GUESS |

### Investors in the funding, the partners' part, shares as agreed, every percentage — DECIDED 2026-10-27 (owner), details GUESSED, live 2026-10-27 (`962ab07`)
The owner on CYC-2026-0001 after its funding was corrected (Abdallah 55,000, Shady 33,084.50, Fares 33,084.49; Ahmad
Eraiby 60,000 and Mohammed Setta 20,000 as temporary investors; repaid 141,168.92): "they should be added to funding as
well right? also this: Each partner's share of the cycle? something looks off" → "fix it". The card read 121,168.99 put
in (the partners only), "equal thirds of what was repaid to Ahmad Eraiby, 141,168.92" at 20,389.64 each, and
"Abdallah 55,000 (45.39%) · Shady (27.3%) · Fares (27.3%)". Display and the `account-funding` endpoint only — no
settlement figure moves.

| Rule | Built | Status |
|---|---|---|
| Put in so far counts everyone | The total and the list hold **every participant's** contribution: the core partners first, then the investors (`participantType` `TEMP_INVESTOR` on the row, "invested" / "استثمر" as how it came in — never "repaid {friend}"), then anyone not on the cycle who paid for it. Cycle 1 reads **201,168.99**. | DECIDED (owner) |
| A target's progress | Counts investors' money too (their contribution at the target's rate), because the target's shares take investors' money off the target — the target is what the whole cycle is funded with. | GUESS |
| The partners' part | What funds the cycle less investors' money. What funds it: the target (set, not below the next figure) or the cost to fund — and on a cycle a friend paid, once anything is repaid him, **what was repaid him or everything contributed to the cycle, whichever is more** (`shares.basis` `REPAID` / `PUT_IN`). Repaid alone took Eraiby's 60,000 off twice: it never went into repaying him, yet came off the repaid figure as investors' money (141,168.92 − 80,000 = 61,168.92). Every contribution is capital the settlement hands back, so together they are the money funding the cycle; the repaid figure stays the floor while contributions are still being entered. One definition, `contributionShares`. Cycle 1: 201,168.99 − 80,000 = **121,168.99**. | DECIDED (the double subtraction is a bug); the rule chosen is a GUESS |
| Why not "repaid − only investors' money that repaid him" | The system does not record whose investment went into repaying the friend (a lender and a user are separate records), and on cycle 1 it gives 121,168.92 — 0.07 short of what the partners entered, because of the pay-off's 0.07 (§18) — so nobody would ever read "as agreed". | GUESS |
| Each share | When **every core partner's contribution is entered** (above zero) **and together they make up the partners' part to the piastre**, each share is what he contributed — "as agreed" (`shares.agreed`), heading "Contributions — as the partners agreed, 121,168.99 EGP between them" / "المساهمات — كما اتفق الشركاء، … بينهم". Otherwise equal shares stay the suggestion, as before; on the `PUT_IN` basis the heading is "equal thirds of everything put into the cycle". Cycle 1: 55,000 / 33,084.50 / 33,084.49, all covered. 30 / 30 / 40 of the cost to fund entered exactly also reads as agreed. | DECIDED (owner: show what was agreed); the "to the piastre, all entered" test is a GUESS |
| Known limit | Before the partners enter anything, a cycle whose investors include the friend's own loan still reads the repaid floor less every investor (cycle 1 with only the investors in: 61,168.92). Nothing records which investor's money repaid him; it corrects itself as the partners' contributions are entered. | OPEN |
| Each one's share of the cycle | The grey box lists **every participant**, investors included — "Each one's share of the cycle, repaying {friend} included:" when there are investors — at the **profit split's own percentages** (`profitSplitView`, the server's `participants[].profitPct`), not a second sum over the partners. No basis (nothing contributed, a partial custom split): amounts without percentages. | DECIDED (owner) |
| "Contribute equal thirds" | Hidden when it has nothing to do: the shares are as agreed, or there is a share to give and every partner has already given it (`shares.stillEgp` 0). Still shown while shares are still to give, and while there is nothing to share yet (advances can be drawn in before a cost exists). "Enter amounts" and "Split equally" stay as the secondary buttons. | DECIDED (owner, 2026-10-27); the nothing-to-share case a GUESS |
| First column of both lists | "Name" / "الاسم" instead of "Partner": investors are listed there too. | DECIDED (owner, 2026-10-27) |
| Percentage rounding | `percentagesOf` (settlement-math.ts), used by `profitSplitView`: **largest remainder** at two places — every row starts at its share rounded down, the missing hundredths go to the rows that lost most, ties to the later row (thirds still read 33.33 / 33.33 / 33.34). They always sum to 100.00 and every row is within a hundredth of its true share. Before, rows were truncated and the last absorbed the rest (Setta read 9.96 for a true 9.9419; 80k/100k/120k read 26.66 / 33.33 / 40.01, now 26.67 / 33.33 / 40.00). Cycle 1 reads **27.34 / 16.45 / 16.45 / 29.82 / 9.94**: each rounded on its own they come to 100.01, so one row gives a hundredth — Eraiby, whose .57 is the smallest rounding-up of the three (Shady and Fares .61). Money lines (`distributeCycleProfit`, 4-place `sharePct`) unchanged. | DECIDED (owner: largest remainder); cycle 1's 29.82 rather than 29.83 follows from it |

### A new temporary investor from the Funding card — DECIDED 2026-10-26 (owner: "add the fix to next up"), live 2026-10-27, details GUESSED
"+ Add investor" picked only existing `TEMP_INVESTOR` accounts and no screen made one, so the first investor met an
empty list. A `+` beside the person picker (`FieldWithQuickCreate`, the registry's `investor` entry in
`components/entities/entity-forms.tsx`) opens a form with a name alone; saving makes the investor, refreshes the
people list and selects him. The participant form underneath keeps what was typed; Cancel on either form leaves
nothing chosen, and the next visit starts empty.

| Rule | Built | Status |
|---|---|---|
| The endpoint | `POST /users/investors`, a name alone (`displayName`), **not** `POST /users`: that one takes the role from the caller, so a `+` reusing it would be a way to make a partner (CLAUDE.md §12). Only core partners may call it (`@Roles('CORE_PARTNER')`; ADMIN_SUPPORT may list users but not create them). | DECIDED (owner: role fixed); the separate endpoint is the agent's choice |
| The role | Always `TEMP_INVESTOR`. Anything else sent (`role`, `email`, `password`) is ignored, not refused — only `displayName` is read. | DECIDED (owner: "role fixed to TEMP_INVESTOR") |
| No office login | The email is made up and never used: `investor-<uuid>@investors.invalid` (`.invalid` is reserved never to exist, so nothing is ever sent there and it is nobody's address). The password is 32 random bytes, stored only as its bcrypt hash and shown to nobody. An investor is refused at login anyway (`OFFICE_NOT_FOR_INVESTORS`, §12). | DECIDED (owner); the address's shape a GUESS |
| The name | Trimmed, inner runs of spaces made one. Empty: `INVESTOR_NAME_REQUIRED`. Longer than **80** characters: `INVESTOR_NAME_TOO_LONG` (`{max}`) — the same limit as a branch name; the form stops at 80 too (`users/new-investor.ts`). | DECIDED (a coded refusal); 80 a GUESS |
| A name already used | **Refused**, `INVESTOR_NAME_TAKEN` (409, `{name}`), when any partner or investor already has it, ignoring case — the picker lists people by name, and two "Ahmad Eraiby"s there cannot be told apart, so the second would be picked by chance. Choose him from the list instead. Two of the same name at once: one is made, the other refused (an advisory lock around the check). | GUESS (2026-10-27) — the owner may prefer two people with one name allowed |
| Arabic | The new strings ("مستثمر جديد", the hint and the refusals) are the agent's wording, for the owner to correct. | GUESS |

### The Partners page's cards show Put in so far — DECIDED 2026-10-28 (owner, from production: "not synced"), built on `feature/partner-cards-put-in`, NOT merged, details GUESSED
Each core partner card read "Capital in" — his contributions only. On production cycle 2 (PURCHASING) had contribution
0 for all three while each had paid advances for it not yet drawn (Abdallah 50,775, Shady 72,100, Fares 51,207): they
showed in the Running accounts and on cycle 2's Funding card, and not on the cards. Display and `GET /users/participation`
only — capital, profit shares, settlements and every money check are unchanged.

| Rule | Built | Status |
|---|---|---|
| The card's money figure | **Put in so far**: over each cycle he is on, the Funding card's own figure — `putInSoFar` (`common/partner-account.ts`) over the same pots (`accountPots` → `byCycle`): his contribution + his advances on that cycle not yet drawn. A drawn advance is inside the contribution, never counted twice (advance 100, 60 drawn → 100, not 160). Computed in the API, returned as `putInEgp` / `undrawnAdvancesEgp` per person and per cycle; `contributedEgp` stays (capital, what settlement hands back). Production-like: Abdallah 55,000 + 50,775 = **105,775** (after the 10,000 is untied), Shady **105,184.50**, Fares **84,291.49**. | DECIDED (owner) |
| Not put in | An advance tied to no cycle (untied money, e.g. the 10,000 being moved off cycle 1), a reversed advance, payouts left in, expenses he paid: they stay in the Running account only. | DECIDED (follows §8's pots) |
| A temporary investor | No account: put in so far is his contribution. | DECIDED |
| An advance on a cycle he is not on | Counted, under that cycle, with capital 0 — the Funding card lists "anyone not on the cycle who paid for it", so the two agree. The cycle then appears in his card's list and its count. | GUESS |
| The sub-line | Only when put in so far differs from capital: "Capital {x} · {y} paid, not drawn yet" / "رأس المال {x} · {y} مدفوع ولم يُسحب بعد", amounts as left-to-right runs. | GUESS (wording) |
| The page's total and the export | The first total tile is "Put in so far" across the core partners, with the same sub-line. The CSV keeps "Capital in" and adds a "Put in so far" column before it (per cycle row, or per person when he has no cycle). | GUESS |
| "Still in play" | Unchanged: capital less capital returned. An undrawn advance is money out too but is not capital; whether it belongs here is | OPEN |

### Change split saved and checked on the server — DECIDED 2026-10-26 (owner), live 2026-10-27, details GUESSED
The Funding card's Change split wrote each participant's % through its own participant PUT and only the dialog checked
they added up to 100; the server refused a partial or off-100 split only at settlement, weeks later (CLAUDE.md §3). One
endpoint now saves the whole split: `PUT /cycles/:id/split` with `{ split: [{ participantId, customProfitPct }] }`
(`customProfitPct` null for none). The dialog sends it once; a refusal is said in the dialog (its own line since
2026-12-24, a toast before) and it stays open with what was typed.

| Rule | Built | Status |
|---|---|---|
| All or none | Every participant of the cycle a percentage, or none (profit then follows the contributions). A participant not named in the list has none — so leaving one out of a split is `PARTIAL_CUSTOM_SPLIT`, and an empty list clears the split. | DECIDED (owner) |
| Adding to 100 | Exactly 100.0000 between them, else `SPLIT_NOT_100` with `{total}` (99.99 and 100.01 are both refused). One definition: `customSplitProblem` / `assertCustomSplit` (settlement-math.ts), which settling (`resolveShares`) and the card's split line (`profitSplitView`) now ask too (CLAUDE.md §11). | DECIDED (owner) |
| Each percentage | A number from 0 to 100 with at most **four** decimals (what `custom_profit_pct` holds, so nothing is rounded between the check and the store), else `SPLIT_PCT_INVALID`. 0 is allowed (a participant agreed to take no profit). A negative one is refused even when the total is 100. | 0–100 DECIDED; four places and 0 allowed GUESS |
| Wrong participants | One not on this cycle — another cycle's, nobody's, or not an id — `SPLIT_PARTICIPANT_NOT_ON_CYCLE`; the same one twice `SPLIT_PARTICIPANT_TWICE`. A cycle that does not exist is a 404. | DECIDED (coded, never a 500) |
| Locked | Under the cycle's lock, refused once the settlement is approved or paid or the cycle closed (`FUNDING_LOCKED_AFTER_SETTLEMENT`, `assertFundingOpen`). | DECIDED (owner 2026-10-18) |
| All or nothing | One transaction: a refusal, or a failure halfway through the writes, leaves every participant as it was. | DECIDED (owner: "all or none") |
| Saving the same split again | Only rows whose percentage changes are written, so the second save changes nothing — and a draft settlement calculated in between stays approvable (`fundingChangedSince` reads the rows' `updatedAt`). One audit row (`UPDATE_PROFIT_SPLIT`, before/after) per save that changed anything. | GUESS |
| Who | Core partners (`@Roles('CORE_PARTNER')`, `cycle.saveSplit` in the office's permissions). | DECIDED |
| The participant PUT | `PUT /cycles/participants/:id` still accepts one participant's `customProfitPct` (an e2e invariant and older callers use it); settling still refuses what it leaves partial. The office no longer calls it for the split. | OPEN — narrow it once nothing else sends a % |


### Profit taken before a cycle is settled — DECIDED 2026-11-08 (owner), on `dev` 2026-11-08, not shipped, details GUESSED where marked

Raised 2026-11-07 ("not now but keep in mind"), decided 2026-11-08: "I think its a normal thing I am allowed to take some
of my share profit any time mid cycle and its recorded of course, and the profit we made does not change". Then, from
the options put to him: up to his **share of the profit already collected**; if he took more than his final payout,
**he owes it back** — taken off his next payout; **any core partner** may record it for any core partner. Called a
*profit draw* in the code ("Profit taken" on screen; since 2026-11-10 part of "Take money from this cycle", below) because *advance* already means paying a supplier for a cycle.

| Question | Rule | Why |
|---|---|---|
| Who | Anyone on the cycle — a core partner **or a temporary investor** (`PROFIT_DRAW_NOT_ON_CYCLE` otherwise). Any core partner records it for anyone on the cycle. | Owner 2026-11-08 for partners. **DECIDED owner 2026-11-16** for investors: "need to show what is the net profit right now (Profit he can take) for investors as well" — replacing the 2026-11-08 GUESS that an investor could not, his fee being settled at the end. |
| How much | His share of the **profit collected**, less his standing draws on that cycle, less anything he still owes from an earlier payout and, for a core partner, less his waiting share of the costs with no cycle (2026-12-22) (`PROFIT_DRAW_OVER_AVAILABLE` with `available`, `share`, `drawn`, `owed`, `costs`). His share is the settlement's own split of the collected profit (by contribution or the agreed percentages), to the piastre: `distributeCycleProfit` run on the collected profit, read through `profitTakeOf` — never a second sum. | Owner 2026-11-08: "share of collected". |
| An investor's share | **Net of his fee**: his part of the collected profit less his fee on that part (`investorFeePct` of it, only on a gain) — what his payout's PROFIT_SHARE line pays. The card says "Profit after his fee of X". | DECIDED owner 2026-11-16 (§8: "a temporary investor's fee comes out of their profit, never their capital"). |
| A partner's share when an investor pays a fee | His part of the collected profit **plus his part of the investors' fees on it** (split equally, as at settlement) — what his payout's PROFIT_SHARE + INVESTOR_FEE_RECEIVED lines pay. So partners + investors add up to exactly the profit collected: the fee moves between them, neither lost nor counted twice. The card says "Includes X of investors' fees". With no investor fee a partner's figure is what it was. | **GUESS 2026-11-16**: the alternative — partners' fee share only at settlement — would leave the fee nobody's to take until then. OPEN for the owner to confirm. |
| Profit collected | The cycle's profit as the settlement reads it now, **times the share of its sales the customers have paid** — each realised order's part from this cycle weighted by the share of that order paid (payments that stand, less cash refunded — `paidAndValueOf`, the dashboard's own reading), never below zero. Every pound collected carries the same share of profit. | **DECIDED** owner 2026-11-08: "use the dashboard's proportional reading for profit draws" (was: what is owed counted against profit first). |
| Funding not entered, a broken split, a loss | Nothing to take: the split's refusal (`CYCLE_NOT_FUNDED`, `PARTIAL_CUSTOM_SPLIT`, `SPLIT_NOT_100`), or zero collected. | No basis, no share (CLAUDE.md §10). |
| The amount and the day | Above zero, at most two decimals (`PROFIT_DRAW_AMOUNT_NOT_POSITIVE`, `PROFIT_DRAW_AMOUNT_PRECISION`), in pounds; the day today or earlier (`DATE_IN_FUTURE`, label `PROFIT_DRAWN`). | GUESS: EGP only. |
| In the ledger | One OUTFLOW, category `profit_draw`, type `PROFIT_DRAW`, on the cycle, owned by the draw (the ledger will not undo it on its own). **Cash on hand goes down; the cycle's profit, the P&L's profit and the dashboard's profit do not change**; Analytics' "investment" leaves it out. | "The profit we made does not change." |
| When | Until the cycle's settlement is approved; refused once it is being settled, settled, closed or cancelled (`PROFIT_DRAW_CYCLE_LOCKED`). GUESS: no check against cash on hand. | The split is agreed at approval (§8, funding lock). |
| At settlement | Calculating writes his draws (and anything he owes from before) as a `PROFIT_DRAWN` line off his payout. A draw or an undo after calculating makes the draft stale: approval and payment refuse (`SETTLEMENT_STALE_DRAWS`) until it is calculated again. Paying marks the draws settled. What the business pays out in all — draws plus payouts — is what it would have paid with no draws. | One reading of the payout (rule 11). |
| Took more than his payout | No cash is pretended in. The payout is nothing, and what his draws came to beyond it is carried (`CARRIED`, on no cycle) and taken off his **next payout on any cycle**; it also lowers what he may take meanwhile. Never more than he drew: a loss beyond that is the payout's, as it always was. GUESS: not taken from his running account. | Owner 2026-11-08: "they owe it back". |
| Undo | Once, with a reason (`PROFIT_DRAW_REASON_REQUIRED`, `PROFIT_DRAW_ALREADY_REVERSED`); an INFLOW pointing at the original puts the cash back. Not once a paid settlement took it (`PROFIT_DRAW_SETTLED`); something owed is undone with its settlement only (`PROFIT_DRAW_CARRIED_NOT_REVERSIBLE`). | History is not rewritten (BRD 10). |
| Reversing a settlement | Frees the draws it took (they stand again, to come off the next settlement) and undoes what it left owing — refused while a later paid settlement holds that (`SETTLEMENT_OWED_TAKEN_LATER`): reverse that one first. | Never a debt taken twice or lost. |
| Two at once | The cycle, then the partner's account, locked for each draw; two draws against the same room cannot both pass. | Doubles are the second-time bug. |

### Capital taken back before a cycle is settled — DECIDED 2026-11-08 (owner), on `dev` 2026-11-08, not shipped, details GUESSED where marked

Owner 2026-11-08: "why am i allowed to take from profit only i have money as well, the money i put to purchase goods …
so that money + profit − expenses, right?" — yes at settlement (capital back plus his share of a profit already net of
expenses). Mid-cycle his capital is stock, customers' debt, or cash that paid sales brought back, and that cash is
everyone's capital, investors' included, so no one takes his ahead of the others. Owner: "yes put todo", then "fetch and
implement next".

- **The recovered share** of a cycle = the cost of the goods customers have paid for ÷ the cycle's cost to fund
  (`CostingService.fundingFor`, the Funding card's figure), never above 1. The cost paid for is each realised order's cost
  from this cycle's batches, less cost given back by returns, times the share of that order paid — the dashboard's and
  profit draws' own reading of "the share paid" (`paidAndValueOf`, rule 11; `common/capital-back-early.ts`).
- **Each participant — core partners and temporary investors alike —** may take back up to the recovered share × what he
  put in (rounded down to the piastre), less the capital he already took back early from that cycle and that stands.
  DECIDED (owner's TODO) that investors take theirs too; GUESS: a partner records it for an investor, as for anyone
  (any core partner records it for anyone on the cycle, the rule for profit draws).
- **Cash, not profit:** one ledger row, category `capital_back_early` (OUTFLOW on the cycle, type
  `CAPITAL_RETURN_EARLY`): cash on hand goes down; it is in CAPITALISED_CATEGORIES, so no profit, P&L or cycle profit
  moves, and Analytics' cycle "investment" leaves it out. Not `contribution`: the contribution rows must keep summing to
  what each put in (check-data 14.1).
- **The split does not move.** Profit is split by contribution, so the contribution the split reads is never lowered by
  an early return (otherwise the person who took his early would lose profit share). At settlement CAPITAL_RETURN is
  still his whole contribution and a new negative line, **CAPITAL_TAKEN_EARLY**, takes off what he already has.
- **A loss:** if his payout comes to less than the capital he took early (plus any profit drawn), the part those account
  for is owed and carried to his next payout on any cycle (a `CARRIED` row, as for profit draws) — an investor too;
  a loss beyond that is a negative payout, as it always was.
- **The rules shared with profit draws:** amount above zero, two decimals, not dated forward (`DATE_IN_FUTURE`, field
  `CAPITAL_TAKEN_BACK`); under the cycle's lock and the person's account lock; locked from the settlement's approval
  (`PROFIT_DRAW_CYCLE_LOCKED`); undone once, with a reason, from the same endpoint (`POST /profit-draws/:id/reverse`),
  never from the ledger; settled with the payout and freed when that settlement is reversed. A draft settlement whose
  CAPITAL_TAKEN_EARLY lines no longer match is refused at approval and payment (`SETTLEMENT_STALE_DRAWS`).
- **A contribution cannot drop below the capital taken back of it** that stands (`CONTRIBUTION_BELOW_CAPITAL_TAKEN_BACK`);
  undo what was taken back first.
- Refusals: `CAPITAL_BACK_NOT_ON_CYCLE` (not on the cycle), `CAPITAL_BACK_OVER_AVAILABLE` (with the share, his part, what
  he took).
- **Screens:** since 2026-11-10 the cycle page's one "Take money from this cycle" card (below); until then a "Capital
  back early" card under Profit taken. The settlement table gets a "Capital taken back" column and each payout's
  breakdown a line, only when someone took some.
- GUESS: the cost to fund includes the expenses charged to the cycle, but the cost paid for counts only the goods' landed
  cost — so even fully sold and paid the share is a little under 100% until settlement; the rest comes back then.
- Check-data: 29/29.1 read capital rows as they read draws; 29.5 capital taken back above what he put in; 29.6 cash taken
  back early with no capital row behind it.

### Taking money from a cycle: one card — DECIDED 2026-11-10 (owner), on `feature/take-money-card`, not merged, the order a GUESS

The owner approved one design (2026-11-10, "one card"): the cycle page's "Profit taken" and "Capital back early" cards
become one, **"Take money from this cycle"** / «سحب أموال من هذه الدورة», with one Take button. Only the screen and one
convenience endpoint change: the two rules above, their records (`ProfitDraw` kinds DRAW and CAPITAL), their settlement
lines (PROFIT_DRAWN, CAPITAL_TAKEN_EARLY), their ledger categories and Analytics stay as they were.

| Question | Rule | Why |
|---|---|---|
| What the card shows | Profit collected and capital recovered (one short line each: what customers have paid for); then per participant — partners and investors — profit he can take now, capital he can take now, taken so far (profit / capital), and **the total he can take now**; what he owes from an earlier payout, when he does. Since 2026-11-16 an investor shows his profit too, net of his fee, and takes it like a partner — profit first, then capital (the profit-draw rule above; was "No profit share", capital only). At settlement his draws come off his payout as a partner's do (PROFIT_DRAWN). One history of everything taken, each row labelled Profit or Capital, each undoable on its own. | **DECIDED** owner 2026-11-10. |
| One take | Pick the person and an amount up to his total. **Profit first, then capital**: as much as his profit room allows, the rest from his capital room (`common/take-money.ts`, `splitTake`). The dialog shows the cut before Take is pressed — 60,000 of 20,000 profit + 50,000 capital reads "20,000 profit + 40,000 capital". Since 2026-12-24 it also shows what is left after, or how far past what there is. | **GUESS 2026-11-10** on the order: profit is his to keep whatever the cycle does next, while capital taken early is what he may owe back if the cycle ends in a loss — so taking profit first leaves him owing least. OPEN for the owner to confirm. |
| Recorded | `POST /cycles/:id/take` writes the profit part (a DRAW and its `profit_draw` cash row) and the capital part (a CAPITAL row and its `capital_back_early` cash row) **in one transaction**, under the cycle's lock then his account's, through the same writers and checks as taking either on its own — so a person never gets half a take. A part of nothing is no row. The note and the day go on both parts. | Owner 2026-11-10 brief: "a person never gets half a take". |
| Refusals | More than his total: `TAKE_OVER_AVAILABLE` (`available`, `profit`, `capital`) and nothing recorded. Not on the cycle: `CAPITAL_BACK_NOT_ON_CYCLE`. Locked: `PROFIT_DRAW_CYCLE_LOCKED`. The amount: `PROFIT_DRAW_AMOUNT_NOT_POSITIVE`, `PROFIT_DRAW_AMOUNT_PRECISION`; dated forward: `DATE_IN_FUTURE`, label `MONEY_TAKEN`. No split yet (`CYCLE_NOT_FUNDED`, …): his profit room counts as nothing, capital can still be taken. | GUESS: one new code for the total, since neither existing one can say "profit plus capital". |
| Undo | Each part on its own, from the existing `POST /profit-draws/:id/reverse` (once, with a reason). | The records stay two. |
| The old endpoints | `GET/POST /cycles/:id/profit-draws` and `/cycles/:id/capital-back` still work; `GET /cycles/:id/take` returns both rooms per person, built from those two reads (no third reckoning). | Rule 11. |

### One partner's money in a cycle, and why the exchange difference is what it is — DECIDED 2026-11-14 (owner, from an approved mockup), on `feature/funding-details-popup`, not merged, details GUESSED where marked

Two read-only explanations on the Funding card. No figure, rule or record changes; both read what the pots and the
friend's repayments already hold.

| Question | Rule | Why |
|---|---|---|
| Details | Each row of "Put in so far on this cycle" that is not an investor's has a **Details** link (How column) opening "{name}'s money in {cycle}": what he paid for this cycle, the money tied to no cycle it drew or can still draw, and the totals. `GET /cycles/:id/partner-money/:partnerUserId` (core partners only, like the funding endpoint). | Owner 2026-11-14: Abdallah could not see where his 65,862.26 came from. An investor has no account. |
| Paid for this cycle | His ADVANCE movements on the cycle, oldest first. A reversed one is listed struck through with "Reversed" and **not counted**. | The account's own rule: only standing movements count. |
| From money tied to no cycle | Shown when this cycle drew untied money or can still draw some. Lists his untied movements (`isUntiedMovement`: a payout left in, an expense he paid, money taken out, an advance or contribution with no cycle), then: drawn into this cycle (`Pots.fromUntied` — what its contributions took beyond its own advances), drawn by other cycles (when any), still untied. | The pots' own split (`potsOf`), never a second sum. GUESS: listing every untied movement rather than only the ones "that funded it" — untied money is one pool, so no row can be said to be the one a cycle drew. |
| Totals | **Total available** = paid for this cycle + untied drawn here + still untied. **Into the cycle's capital** = his CONTRIBUTION movements on it, negative. **Left in his account** = the difference = this cycle's pot + untied money = what the cycle can still draw (the Contributions table's "Available to draw"). A contribution entered by hand shows as **Entered directly**, with **Put in so far** — the row's figure. Production's Abdallah on CYC-2026-0002 reads 50,775 + 5,225; 10,000 untied; 66,000; −65,862.26; 137.74. | GUESS: "left" is his current amounts, honestly — untied money still there may have come from elsewhere. |
| A partner with nothing | An empty state, not a column of zeros. Unknown cycle: 404 `cycle`; unknown partner, an investor or a malformed id: 404 `partner`. | — |
| Available to draw, nothing paid for the cycle | The split line under "Available to draw" drops "0.00 EGP paid for this cycle ·" and reads only "137.74 EGP in his account". | Owner 2026-11-14. |
| Why the exchange difference | The exchange line on a cycle a friend paid gets a **How** link opening one row per standing repayment: day, pounds paid, rate, his currency cleared, and the difference against the rate he paid at ("628.90 gained — rate 15.0443 below 15.20", "24.80 lost — rate 15.2675 above 15.20", "No difference"), under one sentence of how it works, with **On net** — the card's figure. From `exchangeBreakdown` (`common/lender-debt.ts`): the same rows by the same filter as `exchangeDifferenceEgp` (reversed repayments and removed payments out), each row its stored `exchangeDiffEgp`, so they sum to the figure exactly. Production's cycle 2: 12,999.13 AED at 15.2 = 197,586.78; 0 / −628.90 / +24.80 / +299.39 = −304.71, a gain. | Owner 2026-11-14: the line "must explain WHY". |
| The line's wording | "the rate fell since he paid" was only true on net; it now says "on net, you paid {X} less (or more) than it cost the cycle". | Owner 2026-11-14. |

### Settling while a handover's freight is still to pay — GUESS 2026-11-20, on `feature/handover-freight-payments`, not merged

The owner was told the correction of CYC-2026-0002's freight (4,000 AED still to pay) must happen before
settlement. A settlement is **not calculated, not approved, and the cycle not moved to Settlement** while any
handover's freight is to pay: `HANDOVER_FREIGHT_UNPAID` ("CYC-2026-0002 still has 4000.00 AED of handover freight to
pay; record that payment before settling"), from one helper (`assertHandoverFreightPaid`, `common/leg-handovers.ts`)
called by `calculate`, `approve` and the transition. Refusing the draft too matters: a draft settlement locks the
leg's cost (`LEG_COST_LOCKED_SETTLEMENT`), so the payment could not be recorded after it. Meanwhile the leg's cost
carries what is to pay at the Exchange rates page's rate, so the Funding card's cost to fund and equal shares, Take
money and the settlement preview read the estimate (CYC-2026-0002 with 4,000 at 15.2 to pay: cost to fund 317,586.78,
four equal shares of it).

**The "share of the cycle" box beside the friend's repayment — DECIDED 2026-12-01 (owner: "this looks kinda wrong or confusing").** It lists each participant's contribution with his profit percentage. Beside the equal-shares section it is not shown (that section shows the shares, what each put in and the gap; there unequal amounts each read "25%"). Elsewhere each line names the percentage as the profit's: "Abdallah 55,000.00 EGP · 27.34% of the profit". Display only.

### A new cycle splits its profit equally — DECIDED 2026-12-16 (owner), on `feature/default-equal-split`, not merged, details GUESSED where marked

The owner, 2026-12-16: "mohamed youssef is our partner he takes 25% even if he did not pay now he will pay later … we 4
always take 25% until we say otherwise". CYC-2026-0002 already worked this way by hand (25% each through Change split);
now every new cycle starts so. Capital is still returned by contribution; only the profit follows the percentages.

| Question | Rule | Status |
|---|---|---|
| What a new cycle gets | Every active core partner joins (as before, contributions zero) **with a profit share of 100 ÷ n**, stored as each one's agreed percentage (`customProfitPct`). Four partners: 25 each. | DECIDED (owner) |
| Rounding | Four decimals (the column's), the partner who joined last taking the residual so they add up to exactly 100: three are 33.3333 / 33.3333 / 33.3334; one is 100. The card reads them to two places by largest remainder (33.33 / 33.33 / 33.34). Three partners on 90,000 of profit: 29,999.97 / 29,999.97 / 30,000.06. | DECIDED (the brief's rule); the card's reading GUESS |
| Where it lives | One place: `equalSplit` (settlement-math.ts), used by `CyclesService.planCreate`/`create`. The cycle wizard, the assistant's `create_cycle` (its preview names the split) and the history seed all go through `create`. Participants named when creating keep their own percentages. | DECIDED (CLAUDE.md §11) |
| "Until we say otherwise" | Change split on the cycle (`PUT /cycles/:id/split`), unchanged: any whole split, or none ("Split by contribution"). | DECIDED (owner) |
| Existing cycles | Untouched: CYC-2026-0001 keeps its split by contribution, CYC-2026-0002 its 25% each. No migration. | DECIDED |
| Nothing put in yet | The default split alone is **not a basis**: while no contribution is recorded, a cycle whose split is exactly the default reads `NONE`, so the "Funding not entered yet" note shows and settling refuses `CYCLE_NOT_FUNDED` (CLAUDE.md §10). Otherwise every cycle would settle with nobody's capital returned and the goods' cost handed out as profit. A split the partners agreed (50 / 30 / 20) still settles with nothing entered, as before (TC-INV-47). One partner putting money in is enough: the default then stands. "The default" is recognised by its numbers (`isDefaultEqualSplit`: only core partners, none exited, exactly `equalSplit(n)` in any order), so an equal split entered by hand counts the same. | GUESS |
| A core partner added later | If the split is still exactly the default, it is worked out again for everyone now on the cycle (three at 33.3333 become four at 25), in the same transaction, audited as `UPDATE_PROFIT_SPLIT`. If anyone changed the split, he came with his own %, or the cycle never had a split, nothing moves; a changed split then reads partial (`PARTIAL_CUSTOM_SPLIT`) until Change split includes him. | GUESS (simplest rule that keeps the default true and never overwrites an agreement) |
| An investor added later | Never given a default share: an investor's share is a deal. The partners keep their percentages, his is empty, so the Funding card shows the split as partial and settling refuses `PARTIAL_CUSTOM_SPLIT` ("set for every participant or none") until Change split names his share — or clears the split to go by contribution. A core partner joining after an investor does not re-split either (the split names an investor, so it is no longer the default). | GUESS |
| A partner removed before funding | There is no way to remove a participant from a cycle today, so no rule is needed. If one is added, re-splitting the default the same way is the natural rule. | OPEN (no case today) |
| One core partner | 100. A second joining makes 50 / 50. | follows |

### Mohammed Youssef joins as the fourth core partner — DECIDED 2026-12-01 (owner), production data, details GUESSED where marked

The owner, 2026-12-01: "make mohammed youssef a 4th partner, he joined". He had been a temporary investor since
2026-11-20, on CYC-2026-0002 only (25% each by agreement).

| Question | Rule | Status |
|---|---|---|
| What changed | His login's role is `CORE_PARTNER`; his CYC-2026-0002 line is a core-partner line (contribution 89,400, 25%, no fee). Nothing else moved: no ledger row, no one's profit. | DECIDED (owner) |
| From when | His partner record's day is 2026-12-01: running costs (§8 above) and anything else that reads "the partners active on that day" count him from then, not from 2026-11-20. | GUESS ("he joined" read as today) |
| New cycles | Start with all four active core partners; Split equally and Contribute give quarters. | follows (the code counts the active partners) |
| His freight payments on CYC-2026-0002 leg 2 | The three recorded while he was an investor (89,400 EGP) stay his contribution, no debt. One recorded from now on that names him is owed to him, as for any partner (§18); editing one of the old three's payer or amount re-reads him as a partner and would record a debt — record a new payment instead. | GUESS |
| Signing in | His email is still the made-up investor one, so he cannot sign in until a real email and password are set. | OPEN (needs his email) |
| CYC-2026-0001 | Not on it; nothing changes there. | — |

### Everyone shares equally: the gap to an equal share on the Funding card — DECIDED 2026-11-20 (owner: "this must be shown"), on `fix/handover-wording-and-funding-gap`, not merged, details GUESSED where marked

The owner, 2026-11-20: "for cycle 2 we want mohammed youssef to join as a temp investor, and we 4 share everything
equally so 25% contribution each". The split was saved as 25% each; the contributions were not equal (the partners
65,862.26 each, Youssef 59,200 — the freight he paid). The Contributions table read "as the partners agreed" and
"Their own money — not a share" for him, which is wrong when the agreed split is equal for everyone. Display only:
nothing is recorded; Contribute, the top-ups and Take money are how money moves.

| Question | Rule | Status |
|---|---|---|
| When it shows | The agreed (custom) profit split gives everyone the same share: every participant, investors included, has a %, they add up to 100, at least two of them, each within a hundredth of 100 ÷ n (so 33.33 / 33.33 / 33.34 counts) — `agreedSplitIsEqual` (settlement-math.ts). A split by contribution, a partial or unequal one: the table as before. | DECIDED (the owner's case); the hundredth tolerance GUESS |
| Of what | The figure the Contributions table already divides, `contributionShares().ofEgp`: the target when set and not below the cost to fund, otherwise the cost to fund (`fundingFor`: goods, **every leg's freight — a handover leg's included**, expenses charged to the cycle, stock moved in) — or, on a cycle a friend paid, once anything is repaid him, what was repaid or everything put in, whichever is more. | GUESS (one figure for the card, rule 11) |
| Each share | `equalShares` over every participant in the cycle's order: rounded down to the piastre, **the last taking the residual**, so the shares add up to the total exactly (CLAUDE.md §10). `equalShareGap` (`common/partner-account.ts`). | DECIDED (the rounding rule used everywhere) |
| Put in so far | His **contribution** — his capital in the cycle, what settlement hands back — not the "Put in so far" row (which adds advances not yet drawn into a contribution). | GUESS |
| The difference | Contribution − share: "X over" / "X short" / "even". Under the table one line: "To make it equal: Mohammed Youssef pays 4,996.71; Abdallah, Shady, and Fares each take back 1,665.57 to their accounts." Partners over by the same amount are named together; otherwise each on his own; an investor over "takes back" (he has no account). Nobody off: "Everyone has put in exactly his equal share." | DECIDED (owner's message); wording GUESS |
| Investors | Listed with an equal share like everyone ("Temporary investor — an equal share too"); the old partner rows ("from his advances", covered/short) and "Their own money — not a share" give way to these rows while the split is equal. Contribute, Enter amounts and Split equally stay below. | DECIDED (owner: investors share equally here) |
| The endpoint | `GET /cycles/:id/account-funding` → `equalShares: { basis, ofEgp, lines: [{ participantId, participantType, name, shareEgp, contributedEgp, differenceEgp, state }] }` or null. | — |
| CYC-2026-0002 | 197,586.78 (goods and leg 1, the existing card's cost to fund) + 59,200 (handover 1, 4,000 AED at 14.8) = **256,786.78**. Quarters: 64,196.69 × 3 and **64,196.71** for Youssef, the last to join. Youssef **4,996.71 short**, each partner **1,665.57 over**; 3 × 1,665.57 = 4,996.71. The owner's message rounded to 64,196.70 / 4,996.70 / 1,665.56, which do not add up to the piastre (4 × 64,196.70 = 256,786.80). Production has repayments to a friend on this cycle, so the basis there is "everything put in" (256,786.78, the same figure: the contributions were entered to make up the cost). | DECIDED (arithmetic) |
| Arabic | «حصص متساوية», «زيادة», «ينقصه», «لتصبح متساوية: يدفع … ؛ يسترد كلٌّ من … إلى حسابه». | GUESS |


*The one-line "To make it equal: … take back … to their accounts" above is superseded 2026-11-27 by the list of who pays whom, below.*

### Who pays whom to make it equal — DECIDED 2026-11-27 (owner: "beside showing short we should show also, pay for who to be equal right ?"), on `feature/equal-shares-who-pays`, not merged, details GUESSED where marked

Under the equal-shares table, "To make it equal" lists one payment a line, each saying who it goes to. Display
only: nothing is recorded. One definition on the server: `equalShareSettleUp` (`common/partner-account.ts`), returned
as `equalShares.settleUp` (and `equalShares.freightToPay`) by `GET /cycles/:id/account-funding`.

| Question | Rule | Status |
|---|---|---|
| Why some of a shortfall goes to no person | The shares are of the whole cost to fund, so the shortfalls add up to the overs **plus what nobody has put in yet** (Σshort − Σover = cost − contributions). That part is owed outside, not to a partner. | DECIDED (arithmetic) |
| Toward the freight still to pay | `min(handover freight still to pay, Σshort − Σover)` — the freight counted at the rate it is costed at (`cycleFreightToPay`, `common/leg-handovers.ts`: every handover leg's `toPayByCurrency`, the same figures the leg's cost carries). Paid to the forwarder. More freight to pay than nobody put in means the contributions already hold the rest. | GUESS (owner's case: all of it toward the freight) |
| Who pays how much of it | Everyone short, **in proportion to his shortfall**, to the piastre: each part rounded down, the piastres left going one by one to the largest remainders (ties to the earlier in the cycle's order). No one pays more than he is short. | GUESS |
| Into the cycle | Whatever else nobody has put in (not unpaid freight — e.g. the estimate for pieces not handed over yet, or a cost paid outside the contributions): "X puts N more into the cycle", split the same way over what each still has short. | GUESS |
| To the people over | The rest of each shortfall. The largest still short pays the largest still over, as much as both allow, until nobody is left (greedy; ties in the cycle's order) — the fewest payments that rule gives. | DECIDED (owner: "pay for who"); the matching rule GUESS |
| More put in than the shares | Those over with nobody short left to pay them take it back from the cycle (to their accounts; an investor "takes back"). | GUESS |
| Sums | Σ toward the freight + Σ into the cycle + Σ to people = Σ short; Σ to people + Σ taken back = Σ over — exact to the piastre (a thousand seeded cases in the spec). | DECIDED |
| Wording | One bullet a payment; lines that say the same of several people read as one: "Abdallah, Shady, and Fares each pay 13,509.43 EGP toward the freight still to pay (3,000.00 AED)", "Mohammed Youssef pays Abdallah, Shady, and Fares 1,665.57 EGP each", "Shady and Mohammed Youssef each pay Abdallah 300.00 EGP". The parenthesis is the freight still to pay in its currency (several currencies joined with "+"). Arabic: «لتصبح متساوية»، «يدفع كلٌّ من … مبلغ … لسداد الشحن الباقي (…)»، «يدفع … مبلغ … لكلٍّ من …»، «يضع … مبلغ … إضافيًا في الدورة» — «مبلغ» keeps a Latin name from running into the figure. | GUESS |
| CYC-2026-0002 today | Cost to fund 317,486.78 (goods and leg 1 197,586.78; handover 1: 4,000 AED @14.8 + 1,000 @15.1 paid = 74,300, 3,000 to pay @15.2 = 45,600). Quarters 79,371.69 ×3 and 79,371.71. Contributions 65,862.26 ×3 and Youssef 74,300 → short 13,509.43 ×3 and 5,071.71 = **45,600.00, exactly the freight to pay**: every line is toward the freight, nobody pays a person. | DECIDED (arithmetic) |
| The 2026-11-20 case | Cost 256,786.78, nothing to pay: "Mohammed Youssef pays Abdallah, Shady, and Fares 1,665.57 EGP each" (4,996.71). | DECIDED (arithmetic) |
| Mixed example | 317,586.78 to fund (4,000 AED to pay = 60,800), contributions 90,000 / 85,000 / 60,000 / 40,000: Fares 14,049.92 and Youssef 28,536.86 toward the freight (42,586.78 nobody put in, in proportion to 19,396.69 and 39,396.71), Youssef pays Abdallah 10,603.31, Fares pays Shady 5,346.77, Youssef pays Shady 256.54. | — |

*The table of share / contributed / difference and the one-bullet-a-payment list above are redrawn 2026-12-01, below. The figures and the payment plan are unchanged.*

#### Redesigned: bars to the line, then each person's payments — DECIDED 2026-12-01 (owner said the section "needs a redesign", saw three mockups and picked **option A**), on `feature/equal-shares-bars`, not merged, details GUESSED where marked

Presentation only: every amount is still the server's (`equalShareGap` for the lines, `equalShareSettleUp` for the payments, CLAUDE.md §11). The browser only scales the bars and groups the server's payment lines by person; it works out no split.

| Question | Rule | Status |
|---|---|---|
| Heading | "Everyone shares equally", and beside it "4 shares of 79,346.69 · cost to fund 317,386.78" — the first line's share (the last carries the odd piastre) and `ofEgp`. On another basis the same line says "the target", "what was repaid to <friends>" or "everything put into the cycle". | DECIDED (mockup A); other bases GUESS |
| One row a person | Name, "put in X" under it; a bar; a pill "X short" (amber) / "X over" (purple) / "even" (green). "Temporary investor — an equal share too" only under a `TEMP_INVESTOR` — never under a core partner (Youssef is one since 2026-12-01). | DECIDED (mockup A) |
| The bar | One scale for every row: the largest of anyone's share or contribution. Blue = what he put in (up to his share); hatched with a dashed edge = what is missing up to the share; purple = what is over it; a thin dark line at his equal share. On a narrow card the bar drops under the name. | DECIDED (mockup A) |
| Legend | One line under the rows: the line is the equal share; blue put in; dashed missing; purple over. | DECIDED (mockup A) |
| Payments to make it equal | A card per person who pays (the server's lines grouped by payer, in the cycle's order): "Freight still to pay · 2,000.00 AED" (the freight still to pay in its own currency, several joined with "+"), "Into the cycle", "To <name>", each with its amount in pounds; **Total = his shortfall**, the server's figure (the server's lines add up to it, to the piastre). Then a card per person over: "<name> gets", "From <name>" per payment, and an over with nobody left to pay him "takes back" — an investor "Takes back", a partner "Back to his account" — and "Then he's even at <his share>". Cards wrap in a grid (about 190px each). | DECIDED (mockup A); take-back wording GUESS |
| Everyone even | The existing line "Everyone has put in exactly his equal share.", no cards. | DECIDED |
| Colours | Two new tokens: `short` (amber text on amber-soft, 6.4:1) and `over` (violet on violet-soft, 4.8:1); one light palette as everywhere in the office. | GUESS |
| Arabic | «الجميع يتقاسمون بالتساوي»، «مدفوعات لتصبح متساوية»، «يدفع …»، «الشحن الباقي · …»، «إلى …»، «يحصل … على»، «من …»، «ثم تتساوى حصته عند». | GUESS |

### The partners are equal across cycles, not only inside one — DECIDED 2026-12-28 (owner: "if maybe i am short in money from cyc2 i can pay more towards cyc-3 … so at the end we all pay equally accross everything, except the cyc-1 reminder"), details GUESSED where marked
One may put less in one cycle and more in another; what counts is the total. Profit does not move: a counted cycle has an
equal agreed split, and capital goes back at settlement to whoever put it in. Nothing here records money.

| Question | Rule | Mark |
|---|---|---|
| Which cycles count | Every cycle not closed or cancelled, with all of today's active core partners on it and an equal agreed split. So CYC-2026-0001 and its remainder, from before Mohammed Youssef, do not. The page names each open cycle left out and why. | DECIDED for cycle 1; the general rule is a GUESS |
| A remainder | Counts when all of them are on it and the cycle it is the rest of splits equally (owner 2026-12-28: "maybe we 4 are on that reminder as well"). What counts is the capital that has arrived in it, so nothing twice: it arrives when its cycle is paid, and that one drops out then. Its shares were fixed when it was kept open, so Even up never asks for more on it. | DECIDED that it counts; the rest GUESS |
| A settled cycle | Drops out when it closes: everyone has their capital back, but for what stays in its remainder. | GUESS |
| What a partner has in | His contributions on the counted cycles, less capital he took back early. Money recorded as paid but not yet drawn into a cycle is in his account, not in this total. | GUESS |
| Behind | How much less he has in than the partner with the most. | GUESS |
| Who pays next | What the counted cycles still need goes first to whoever has in least, up to the next one, then to them together, to the piastre. Nobody is asked to take money out, so a small cost may not level everyone; the rest carries to the next cost. | GUESS |
| Even up | On a counted cycle that still needs money: opens Enter amounts filled in with those amounts; each can be changed. Saving records contributions as Enter amounts does. | DECIDED |
| "Payments to make it equal" | On a cycle counted with at least one other, who pays next across the cycles takes its place; two answers to one question would disagree. Alone, or not counted, it stays. | GUESS |
| Costs with no cycle | Not in it: the partners already share those equally. | as before |

One definition: `apps/api/src/common/equal-across-cycles.ts`; `GET /partner-accounts/equal-shares`. Each cycle's cost and
contributions are its own Funding card's figures, added up.

### A temporary investor paid out and removed before the cycle settles — DECIDED 2026-11-27 (owner), on `feature/investor-exit`, not merged, details GUESSED where marked

The owner on CYC-2026-0001 (Selling, no settlement yet; Abdallah 55,000, Shady 45,584.50, Fares 45,584.49, and the
temporary investors Ahmad Eraiby and Mohamed Osama 27,500 each, no fee, profit split by contribution — each investor
13.6701%): "we want to kick them both out by giving them their money", with their profit "until today with all
expenses". After the exit they share nothing more — no later profit, no later cost, no unsold stock, no customers'
debt; their share passes to the remaining partners. **DECIDED** (owner's words).

| Question | Rule | Status |
|---|---|---|
| Where | The Take money card: an investor's row has **Pay out and remove** (only while the cycle may still be taken from — not once its settlement is approved). One dialog. | GUESS (placement) |
| What he is paid | His capital (his contribution) + his share of the cycle's profit **as the settlement projects it now** (every cost charged or shared to the cycle so far, goods lost, exchange difference) — the projection's own line for him (`distributeCycleProfit` on the **whole** profit, net of his fee if any), never a second split — less what he already took early (profit drawn, capital taken back, anything owed from an earlier payout: `deductionsFor`, the very figure the settlement takes off). Shown before Save: capital, share (% of the profit), taken, paid now, and its cut into profit and capital. | DECIDED (owner) |
| CYC-2026-0001 | Profit 34,433.90 → each investor 13.6701% = **4,707.15**, + 27,500 = **32,207.15** each, both on the same day (the second, by contribution among the four left, is 4,707.15 too). The card today allows only what customers have paid for (≈4,473.75 profit + 22,972.73 capital); the partners advance the rest. | DECIDED (arithmetic) |
| The day | Today by default; not dated forward (`DATE_IN_FUTURE`, label `INVESTOR_EXITED`). The figures are as of now whatever day is entered. | GUESS |
| Who pays | **The business's cash**, today — even beyond what customers have paid so far. No other payer is offered. | GUESS (owner may want a partner to pay from his account) |
| Recorded | One transaction, under the cycle's lock then his account's (`POST /cycles/:id/participants/:participantId/exit`, core partners only; `GET` the same path previews it): the profit part as a `profit_draw` (type `PROFIT_DRAW`) and the capital part as `capital_back_early` (type `CAPITAL_RETURN_EARLY`) — the existing categories, so **the cycle's profit does not change** (cash on hand goes down) — each `ProfitDraw` row carrying `exit_participant_id`; and his participant row frozen: `exited_on`, `exit_capital_egp`, `exit_gross_profit_egp`, `exit_fee_egp`, `exit_profit_egp`, `exit_share_pct`, `exit_cycle_profit_egp`, `exit_paid_egp`, `exited_at`, `exited_by` (migration `20261127100000_investor_exit`, additive; a check keeps them all-or-none, investors only, paid ≥ 0). | GUESS (records) |
| After, everywhere | His share is **fixed** at what he was paid. The cycle's profit at settlement less every exited share (before fees) is split among those still on it by their own basis — their contributions, or their agreed percentages **renormalised among them** (GUESS). His fee, if any, still passes to the core partners. One rule: `distributeCycleProfit` reads the frozen columns (`exitedShareOf`), so the settlement, its preview, Take money, the Partners page and the Funding card's percentages agree. | DECIDED (owner); renormalising a custom split GUESS |
| At settlement | His lines: CAPITAL_RETURN 27,500, PROFIT_SHARE 4,707.15, and the exit's rows taken off as PROFIT_DRAWN and CAPITAL_TAKEN_EARLY — he is paid **0**, no payout row. The breakdown says "Exited <day>: capital 27,500, profit 4,707.15 — paid 32,207.15 then". What the business pays out in all (exits + draws + payouts) = all capital + the cycle's profit at settlement. The remaining partners' capital back is unchanged. | DECIDED |
| A cost after the exit | Only the remaining partners bear it (and anyone still on the cycle). | DECIDED (owner) |
| Take money after | Exited: greyed, "Exited <day> · paid 32,207.15", capital and profit he was paid, no buttons, not in the Take list; his rows "Paid out when he left", never undoable. The others' **profit** room is their share of (profit collected − what the exits fixed), and their **capital** room the recovered share of what everyone put in less the capital the exits paid out, spread over their contributions (`remainingRecoveredShare`, `common/investor-exit.ts`; "After the exits: X% of the remaining partners' capital"). So the money the partners advanced cannot be taken again; it comes back as customers pay. | DECIDED (owner: "the partners advance the rest"); the formula GUESS |
| A loss | His share of a loss comes off his capital, as it would at settlement (27,500 with −1,367.01 → 26,132.99). Profit he drew beyond his share comes off his capital too. If even his capital does not cover what he took, refused: `EXIT_PAYOUT_NEGATIVE` (`owes`) — an exit pays out, it does not collect. | GUESS |
| Refusals | A core partner (or someone on the cycle as a partner too): `EXIT_NOT_AN_INVESTOR`. Already exited: `EXIT_ALREADY_EXITED` (two at once: one is paid). Being settled, settled, closed or cancelled: `EXIT_CYCLE_LOCKED`. No core partner on the cycle: `EXIT_NO_PARTNER_LEFT`. A split with no basis: the split's own code (`CYCLE_NOT_FUNDED`, `PARTIAL_CUSTOM_SPLIT`, `SPLIT_NOT_100`). Unknown cycle or participant, or one on another cycle: 404. | — |
| Frozen | Taking, or undoing anything he took, after the exit: `EXIT_PARTICIPANT_EXITED`. His contribution or fee edited, or his agreed % changed: refused the same way (the others may still change theirs). A draft settlement calculated before the exit is refused at approval (stale funding / draws) until calculated again. | GUESS |
| Reversing the settlement | The exits stand; their rows stand again unsettled, as draws do; settling again pays exactly the same. An exit itself is never undone. | GUESS |
| Partners page | His cycle row reads "Exited <day> · paid X"; his returned and profit are what he was paid, not counted again when the cycle's settlement is paid; no accrued profit. | GUESS |
| With a remainder open (2026-12-01) | No exit on a cycle whose remainder is open (not undone), nor on a remainder: `EXIT_REMAINDER_OPEN`. The remainder's shares and capital were fixed with him on it, and an exit priced on the parent alone could not settle his part of the remainder. Settle the remainder, or undo keep open, first. | DECIDED (coordinator, review of PR #26) |
| Arabic | «صرف وإخراج», «خرج يوم … · صُرف له …», the dialog and refusals in the agent's wording. | GUESS |

### Goods damaged in storage in the cycle's profit — DECIDED 2026-11-28 (owner), on `feature/mark-damaged`, not merged, details GUESSED where marked (decided by the assistant 2026-11-28; owner can change)

Marking units damaged (§3) records their landed cost as a loss of the batch's cycle. It is the same kind of figure as
goods lost on the way and samples written off — goods the cycle paid for that will never sell — so it is one more part
of the **one** write-off figure, `cycleWriteOffsEgp(...).total` (`damagedInStorage`, beside `lostOnTheWay` and
`samplesWrittenOff`), never a parallel sum. What it is NOT: not a ledger expense, not cost of goods sold, not a cost
recovery; no money moves.

| Where | What it does | Status |
|---|---|---|
| Settlement and its preview | Off the profit with the other write-offs; its own cost line, **Damaged in storage** (`loss` / `damaged_in_storage`) in the payout breakdown. | DECIDED (owner: a loss of the cycle); own label GUESS |
| Take money, the Partners page, the Funding card's %, the exit preview | All read the settlement projection, so all see it. A partner's profit room is his share of the profit collected; a damage lowers it, never below 0 — a draw already taken beyond it is not refused nor shown as owed here (it comes off his payout at settlement, as any draw). | DECIDED (one definition); floor at 0 GUESS |
| An exited investor | His frozen figures never change. A damage recorded after his exit falls only on those still on the cycle (`distributeCycleProfit` reads the frozen share). "After" means recorded after, whatever day it is dated. Undoing a damage that predates the exit is allowed; the gain goes to those still on the cycle. | DECIDED (owner: later costs are theirs); the undo GUESS |
| Dashboard net profit, Analytics P&L, What made a bar, the cycle comparison and the cycle page's profit card | The same figure; in Analytics its own line **Damaged in storage**, dated by the day entered, one row per damage in What made a bar. The profit card's line is now "Lost and written off" (it already carried samples written off). An undone damage is in no period. | GUESS (label, day) |
| A draft settlement | A damage marked or undone after it was calculated makes it stale: approving it is refused (`SETTLEMENT_STALE_WRITE_OFFS`) until it is calculated again, so a pre-damage draft is never approved or paid. Approved or paid: the damage is refused (`CYCLE_SETTLING`). | GUESS |

CYC-2026-0001 on a copy of production (2026-11-28): 2 phone holders at 595.382 → **1,190.76**; profit 34,433.90 →
33,243.14; Abdallah's payout 64,414.30 → 63,966.24, Shady 53,387.15 → 53,015.80, Fares 53,387.14 → 53,015.79; each
exited investor stays at 32,207.15. Undone: back to 34,433.90.

### A cycle's remainder: settle the main part, keep the slow tail open — DECIDED 2026-12-01 (owner), on `feature/cycle-remainder`, not merged, details GUESSED where marked

Owner, 2026-12-01: "lets say we finished 90% of cycle 1 we want to settle to take money but there is still another 10%,
and its slow … so i move to a smaller section just so I can clear the big cycle"; on the first attempt, which moved the
leftovers to a new cycle through the wizard: "you added a new cycle with new legs new shipments new data ??? … maybe a
sub cycle so it shares all the data already from the parent cycle". Expenses can be recorded on it ("yes"). Layout:
originally two tabs, superseded on 2026-12-18. Migration `20261202100000_cycle_remainder` (additive).

| Rule | What | Status |
|---|---|---|
| What it is | A **remainder** belongs to one cycle (its parent). It is a cycle row of its own kind (`import_cycles.kind = REMAINDER`, `parent_cycle_id`), so every path scoped to a cycle — expenses, sales, returns, samples, its settlement, running costs, stock — works on it unchanged. No purchase order, no leg, no shipment, no wizard; it shows its parent's by link. A CHECK constraint keeps exactly one parent on a remainder and none on a main cycle. | DECIDED (owner: "sub cycle"); the data model GUESS |
| Its code | The parent's code + " · R" (`CYC-2026-0001 · R`). It uses no cycle number: the next new cycle is still the next number. | DECIDED (spec 1) |
| One at a time | At most one open remainder per cycle (`REMAINDER_ALREADY_OPEN`); a remainder never has one of its own (`REMAINDER_OF_REMAINDER`). | GUESS |
| Where it is listed | A remainder has its own card, code, search result and status. Selling lists the selling remainder and excludes a closed parent. Active counts follow each cycle’s own status. Undone remainders stay hidden. Each picker offers a remainder only once. | DECIDED 2026-12-18 (owner) |
| Who is on it | The parent's participants still on it — partners and temporary investors not exited (an exited investor none; a partner not on the parent none, as Mohammed Youssef on CYC-2026-0001). An investor keeps his fee %. | DECIDED (decisions 17, 21) |
| Keep the rest open | On the parent's page while it is Selling and its settlement is not approved or paid: a dialog with every unit on the shelf and every unit at shops as samples (each line adjustable; a line at 0 stays on the parent), the carry switch (on by default; off allowed), the reason and day, and before confirming the costs carried, "what stays open: goods + carried costs = capital" and each one's share. One confirm makes the remainder and moves the goods through **the one move there is** (§8 leftovers, carried costs and samples moving, 2026-12-01). The ledger rows read "kept open in its remainder". | DECIDED (spec 4, 5; decision 7) |
| Refused | Nothing chosen (`REMAINDER_NOTHING_LEFT`); the parent's settlement approved or paid (`REMAINDER_PARENT_LOCKED`); the parent not Selling (`REMAINDER_PARENT_NOT_SELLING`); a second one (`REMAINDER_ALREADY_OPEN`); units still on the way, more than there is, a future day — the move's own refusals. A draft on the parent goes stale (`SETTLEMENT_STALE_COSTS`). | DECIDED (spec 14; decisions 10–13) |
| Its capital | Goods kept at landed cost + the costs the move carried, frozen on the move. CYC-2026-0001: 16,904.87 + 1,214.88 = **18,119.75**. Rounded to the piastre once — the exact sum of qty × unit cost, half away from zero, plus the carried costs — and that one figure is split, so the shares always add up to the capital shown (a 16,904.8679 of goods once gave shares summing to 18,119.74 against 18,119.75). | DECIDED (spec 7); rounding fix 2026-12-01 |
| Fixes from the scenario run (2026-12-01) | **Dates:** Mark damaged on a remainder's batch is refused before the day it was kept open (`REMAINDER_DATE_BEFORE`, the one helper sales and the ledger use); returning or writing off samples takes no date from the caller (it is now), so nothing there can be backdated. **Where its goods are:** units damaged and samples written off are one **Written off / damaged** tile, so shelf + at shops + sold + written off/damaged add up to what was kept open (the server sends `writtenOffQty` per batch). **Undo hint:** when something has happened on the remainder it says so and to settle it instead (reversing the parent is refused for it too), before it says the parent's settlement is locked. **Moving out:** a remainder's transfer preview is refused like its move (`REMAINDER_NO_MOVE_OUT`), and the unsold-stock prompt on its settlement offers selling or writing off, not Move leftovers. **ROI:** a remainder's ROI is its profit over its **capital** (contributions), labelled "ROI on capital"; a main cycle's stays profit over the cost of goods sold (`roiBasis`). | DECIDED (coordinator, scenario run); ROI on capital GUESS |
| Each one's share | The capital split by the parent's own split among those still on it — `distributeCycleProfit`, the one function, to the piastre, the last line taking the residual: CYC-2026-0001 **6,818.04 / 5,650.85 / 5,650.86** (the spec's 6,818.13 / 5,650.86 / 5,650.76 were wrong). Stored as each one's **contribution** on the remainder, and its profit splits **by contribution** — the parent's ratio, with no agreed % to fail `SPLIT_NOT_100` (37.6277 + 31.1862 + 31.1862 = 100.0001). | DECIDED (decisions 1, 2) |
| Funded from the parent's payout | When the parent's settlement is marked paid, each one's payout leaves his share in the remainder, never more than the payout: a line **Left in the remainder −X** on the payout, "If paid today" on a draft or approved one. No cash moves for it: his payout row stands in full and his contribution to the remainder arrives beside it (a `contribution` row through the one contribution writer), so cash goes down by what he is **handed** only — CYC-2026-0001: 169,943.60 of payouts, 151,823.85 handed. A partner who also leaves his payout in his account leaves only what he is handed. Until then the remainder reads "to come from <parent>'s payout". | DECIDED (spec 8, owner's intent); mechanism GUESS — see below |
| A payout smaller than the share | What it can is left in; the rest is **still owed into the remainder**, shown on its page and his payout. He pays it in from his account (Contribute on the remainder, never above what he owes: `REMAINDER_PAID_IN_MORE_THAN_OWED`); still unpaid at the remainder's settlement, it comes off his payout there (line `REMAINDER_OWED`, "Capital share not put in"). Never a CARRIED owed row for it. A parent payout of nothing or less leaves 0.00 (recorded as 0, his whole share then owed). On the remainder's settlement a loss plus an owed deduction can take a payout below zero, like any loss beyond capital (he then owes the business, as on any cycle). What the draft took off must still be what he owes at Approve and at Mark paid: a share paid in or taken back after Calculate makes the draft stale (`SETTLEMENT_STALE_FUNDING`, calculate again). | DECIDED (decision 4); the staleness rule review of PR #26 |
| Its funding | Its participants and shares cannot be edited (funding lock `REMAINDER`); only a share still owed is paid in. Contributions before the parent is paid are refused (`REMAINDER_PARENT_NOT_PAID`). | GUESS |
| On it | Expenses, sales, returns and the shops' samples decisions land on it alone; the parent's figures do not move. Its goods keep their check-in, so they still sell first. Nothing on it may be dated before it was kept open — its `startedOn`, the day the page shows (`REMAINDER_DATE_BEFORE`: New Entry, a sale, "They're buying"). Running costs: it takes **no share** of them — a rent dated while it sells is shared among the other running cycles under the existing rules, or waits for the next one; a cost recorded on it directly still lands on it. | DECIDED (spec 10; decision 9); running costs GUESS, flagged to the owner (review of PR #26, replacing "a running cycle under the existing rules") |
| Goods in and out | Nothing is moved into an open remainder later (`TRANSFER_TARGET_REMAINDER`) and nothing out of it (`REMAINDER_NO_MOVE_OUT`); a returned parent unit stays on the parent under the closed-cycle rules. | GUESS (decisions 6, 14) |
| Its settlement | Calculate → Approve → Mark paid, as any cycle: its sales − cost of its goods sold − its costs (the carried-in lines and anything recorded on it), split by its contributions. Not before the parent is paid (`REMAINDER_PARENT_NOT_PAID`, checked again under the remainder's lock at Calculate, Approve and Mark paid). **Settle the remainder** is offered to core partners only once the parent is paid and until it is settled; otherwise one line says why. Settled, the parent shows "Remainder settled". | DECIDED (spec 11); the order GUESS (decision 5) |
| The page | A remainder has its own address and links back to the original cycle for purchases and shipments. The original links to the remainder. Old tab bookmarks open the linked page. Stock, capital, partners, expenses, profit, settlement and undo stay scoped to the remainder. | DECIDED 2026-12-18 (owner) |
| Undo keep open | While the parent's settlement is not approved or paid (`REMAINDER_PARENT_LOCKED`) and nothing has happened on the remainder (`REMAINDER_HAS_ACTIVITY`: a sale, even cancelled; an expense, even reversed; a samples decision; a draw; a settlement; a payment in), everything goes back through the move's own undo and the remainder is CANCELLED — gone from the page, list and pickers. The keep-open move is never undone on its own (`TRANSFER_UNDO_REMAINDER`). | DECIDED (spec 15; decisions 10–12) |
| Investor exits | Refused on a cycle whose remainder is open and on the remainder itself (`EXIT_REMAINDER_OPEN`; see the exits rules above). | DECIDED (review of PR #26) |
| Reversing the parent's paid settlement | Refused once anything has happened on the remainder (`REMAINDER_HAS_ACTIVITY`). Otherwise the left-in contributions are mirrored out and the remainder is "to come" again; paying again writes the same. | DECIDED (spec 16, decision 16); details GUESS |
| Who | Core partners (Keep the rest open, undo). | DECIDED (spec 17) |
| Exited investors | Untouched: their frozen figures, their settlement lines and their place on nothing of the remainder. The carried relief on the parent goes only to those still on it (CYC-2026-0001: +457.13 / +378.88 / +378.87). | DECIDED (decision 17) |

**The left-in mechanism (GUESS, differs from decision 15).** Decision 15 asked to reuse the payout-left-in machinery:
`PAYOUT_LEFT_IN` into the partner's account, then a `CONTRIBUTION` drawn from it into the remainder. A temporary investor
still on the parent has no account, so that path cannot carry his share (decision 21). Built instead: the payout row
stands in full (as for a payout left in an account), and the remainder's contribution arrives as a `contribution` row
through `recordContributionChange`, the one writer — the same cash result (151,823.85 out on CYC-2026-0001), check 14.1's
rule that contribution rows sum to what was put in holds for the remainder as "rows = what arrived of the share", and no
new category. What the payout left in is kept on the remainder's participant (`left_in_egp`) for the payout line.

Shares on the remainder, as a contribution: on a remainder `contribution_amount` is the **share**, and the ledger's
`contribution` rows are what has **arrived** of it — checks 14 and 14.1 skip remainders; 14.2–14.7 check them (arrived
within the share and never before the parent is paid; shares add up to the capital; funded only by the parent's paid
settlement; one main parent, no orders or legs; one open remainder at a time).

The transfer preview's "Only 0 of … can be moved" (spec 18, fixed with this): the owner's 400 on
`POST /cycles/:id/transfers/preview` came from the form, not the shelf. The preview was cached under the movable list's
key, so saving a move refetched it with the old lines against the stock that had just moved; and with the office's
one-minute freshness a reopened dialog showed the last list as current and previewed units already gone. The list is read
fresh on every open, the preview waits for it, and saving drops the preview before anything is refreshed. Units held for
a shop's request are now refused by name (`TRANSFER_UNITS_HELD`, "1 on the shelf held for <shop>"), never a bare
"Only 0". The "Start a new cycle for them" link in Move leftovers is gone (spec 6, GUESS: it is what misled).
