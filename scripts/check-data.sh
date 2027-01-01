#!/usr/bin/env bash
# Look for records the business could not have produced.
#
# Written after a cleanup found payments dated in the future, 9,300 of money
# attached to no order, and five ledger rows pointing at payments that had been
# deleted. Guards in the code stop new ones; this finds what is already there,
# including anything written before a rule existed.
#
# Every count should be zero. Run it after a data fix, after restoring a
# backup, or whenever a figure on screen looks wrong.
set -euo pipefail
DB=${DB:-motorcycle_parts}
CONTAINER=${CONTAINER:-motorcycle_parts_db}
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)

# The checks, defined once. Printed as a table for a person, and summed for an
# exit code so a script can act on it — parsing the table to decide whether
# anything failed is how the reset script came to warn on every clean run.
CHECKS=$(cat <<'SQL'
SELECT 1::numeric AS ord, 'ledger points at a payment that does not exist' AS check_name,
         count(*) FROM financial_transactions f
   WHERE f.related_type='PAYMENT'
     AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.id=f.related_id)
  UNION ALL SELECT 2, 'ledger points at a sale order that does not exist',
         count(*) FROM financial_transactions f
   WHERE f.related_type='SALE_ORDER'
     AND NOT EXISTS (SELECT 1 FROM sale_orders o WHERE o.id=f.related_id)
  UNION ALL SELECT 3, 'ledger points at a cycle that does not exist',
         count(*) FROM financial_transactions f
   WHERE f.cycle_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM import_cycles c WHERE c.id=f.cycle_id)
  UNION ALL SELECT 4, 'batch points at a cycle that does not exist',
         count(*) FROM inventory_batches b
   WHERE NOT EXISTS (SELECT 1 FROM import_cycles c WHERE c.id=b.cycle_id)
  UNION ALL SELECT 5, 'movement points at a batch that does not exist',
         count(*) FROM inventory_movements m
   WHERE NOT EXISTS (SELECT 1 FROM inventory_batches b WHERE b.id=m.batch_id)
  UNION ALL SELECT 6, 'batch holds more than was ever received',
         count(*) FROM inventory_batches WHERE remaining_qty > received_qty
  UNION ALL SELECT 7, 'batch holds a negative quantity',
         count(*) FROM inventory_batches WHERE remaining_qty < 0
  UNION ALL SELECT 7.1, 'batch: sellable plus held does not equal what is there',
         count(*) FROM inventory_batches
   WHERE saleable_qty + reserved_qty <> remaining_qty
  UNION ALL SELECT 7.2, 'batch: sellable quantity is negative',
         count(*) FROM inventory_batches WHERE saleable_qty < 0
  -- No stock below zero, and no more promised than is there (2026-11-29).
  UNION ALL SELECT 7.3, 'batch: live holds exceed what is sellable',
         count(*) FROM inventory_batches b
   WHERE (SELECT coalesce(sum(r.qty),0) FROM inventory_reservations r
           WHERE r.batch_id=b.id AND r.status='ACTIVE'
             AND (r.expires_at IS NULL OR r.expires_at > now())) > b.saleable_qty
  UNION ALL SELECT 8, 'sale order worth less than nothing',
         count(*) FROM sale_orders WHERE total < 0
  UNION ALL SELECT 9, 'payment received on a date that has not arrived',
         count(*) FROM payments WHERE received_on > (now() AT TIME ZONE 'Africa/Cairo')::date
  UNION ALL SELECT 10, 'purchase order placed on a date that has not arrived',
         count(*) FROM purchase_orders WHERE ordered_on > (now() AT TIME ZONE 'Africa/Cairo')::date
  UNION ALL SELECT 11, 'payment allocated beyond its own amount',
         count(*) FROM payments p
   WHERE (SELECT coalesce(sum(a.amount),0) FROM payment_allocations a WHERE a.payment_id=p.id) > p.amount
  UNION ALL SELECT 12, 'order allocated beyond its own total',
         count(*) FROM sale_orders o
   WHERE (SELECT coalesce(sum(a.amount),0) FROM payment_allocations a WHERE a.sale_order_id=o.id) > o.total
  -- A returned order may keep what was paid on it when that money went back
  -- as a cash refund: it came in for the order and left again (2026-11-06,
  -- RET-2026-00007). Only payments beyond the cash refunded are stranded.
  UNION ALL SELECT 12.1, 'money allocated to a cancelled or returned order',
         count(*) FROM sale_orders o
   WHERE (o.status = 'CANCELLED'
          AND EXISTS (SELECT 1 FROM payment_allocations a WHERE a.sale_order_id = o.id))
      OR (o.status = 'RETURNED'
          AND (SELECT coalesce(sum(a.amount),0) FROM payment_allocations a WHERE a.sale_order_id = o.id)
            > (SELECT coalesce(sum(r.refund_egp),0) FROM sale_returns r
                WHERE r.sale_order_id = o.id AND r.refund_method = 'CASH'))
  -- A credit note lowers what is owed, never below zero, so credit beyond the
  -- balance vanished: paid plus credited came to more than the order. Fares
  -- returned a paid 2,000 order on a credit note and the 2,000 was nowhere
  -- (2026-11-06); a cash refund was what happened.
  UNION ALL SELECT 12.11, 'credit note bigger than what the order still owed',
         count(*) FROM sale_orders o
   WHERE (SELECT coalesce(sum(a.amount),0) FROM payment_allocations a
           JOIN payments p ON p.id = a.payment_id
          WHERE a.sale_order_id = o.id AND p.status <> 'REVERSED')
       + (SELECT coalesce(sum(r.refund_egp),0) FROM sale_returns r
          WHERE r.sale_order_id = o.id AND r.refund_method = 'CREDIT_NOTE')
       > o.total
  UNION ALL SELECT 12.2, 'cancelled order still showing a balance',
         count(*) FROM sale_orders
   WHERE status = 'CANCELLED' AND outstanding <> 0
  -- 12.3 used to be "stock received while a leg says it has not arrived". A
  -- shipment arrives in deliveries now (2026-10-10, §1), so a leg that is
  -- partly arrived and has stock received from its first delivery is the
  -- normal case, and the old check fired on every one. These four ask what
  -- deliveries and losses cannot do instead.
  --
  -- What a leg can deliver or lose is what entered it: the order, for the
  -- first leg; what the leg before it delivered, for a later one.
  UNION ALL SELECT 12.3, 'a leg delivered or lost more of a product than entered it',
         count(*) FROM (
           WITH legs AS (
             SELECT l.id, l.cycle_id,
                    lag(l.id) OVER (PARTITION BY l.cycle_id ORDER BY l.sequence) AS prev_id
               FROM shipping_legs l
           ), moved AS (
             SELECT d.leg_id, dl.purchase_order_item_id AS item_id, dl.qty, 0::numeric AS lost
               FROM shipment_delivery_lines dl JOIN shipment_deliveries d ON d.id = dl.delivery_id
             UNION ALL
             SELECT x.leg_id, x.purchase_order_item_id, 0, x.qty FROM shipment_losses x
           ), per_leg AS (
             SELECT leg_id, item_id, sum(qty) AS delivered, sum(lost) AS lost
               FROM moved GROUP BY leg_id, item_id
           )
           SELECT 1 FROM per_leg p
             JOIN legs g ON g.id = p.leg_id
             JOIN purchase_order_items poi ON poi.id = p.item_id
            WHERE p.delivered + p.lost > CASE
                    WHEN g.prev_id IS NULL THEN poi.ordered_qty
                    ELSE coalesce((SELECT q.delivered FROM per_leg q
                                    WHERE q.leg_id = g.prev_id AND q.item_id = p.item_id), 0)
                  END
         ) over_delivered
  -- Every unit ordered ends up in stock or lost, once. More than that is a
  -- unit counted twice — in a batch and as a loss, or as losses on two legs.
  UNION ALL SELECT 12.4, 'order line: received plus lost is more than was ordered',
         count(*) FROM purchase_order_items poi
   WHERE coalesce((SELECT sum(b.received_qty) FROM inventory_batches b
                    WHERE b.source_po_item_id = poi.id), 0)
       + coalesce((SELECT sum(x.qty) FROM shipment_losses x
                    WHERE x.purchase_order_item_id = poi.id), 0)
       > poi.ordered_qty
  -- A loss is valued when it is marked (§2) and never re-priced; its cost
  -- must be its quantity at the unit cost it was marked at.
  --
  -- One exception, by design (§2, amendment 9): the event that accounts for
  -- the last units of an order line takes the rounding residual, so the
  -- batches and losses of the line re-sum to its landed total. That loss
  -- stores the residual as its cost and the residual over its quantity (to
  -- four places) as its unit cost, so the two can differ by the four-place
  -- rounding — never by more than half a piastre plus half a ten-thousandth
  -- per unit. It is allowed only on the final event of the line: fully
  -- accounted for, and no batch or loss on it recorded after this one.
  UNION ALL SELECT 12.5, 'a loss whose cost is not its quantity times its unit cost',
         count(*) FROM shipment_losses x
   WHERE x.cost_egp <> round(x.qty * x.unit_cost_egp, 2)
     AND NOT (
       abs(x.cost_egp - x.qty * x.unit_cost_egp) <= 0.005 + x.qty * 0.00005
       AND (SELECT poi.ordered_qty FROM purchase_order_items poi
             WHERE poi.id = x.purchase_order_item_id)
         = coalesce((SELECT sum(b.received_qty) FROM inventory_batches b
                      WHERE b.source_po_item_id = x.purchase_order_item_id), 0)
         + (SELECT sum(y.qty) FROM shipment_losses y
             WHERE y.purchase_order_item_id = x.purchase_order_item_id)
       AND NOT EXISTS (SELECT 1 FROM shipment_losses y
                        WHERE y.purchase_order_item_id = x.purchase_order_item_id
                          AND y.created_at > x.created_at)
       AND NOT EXISTS (SELECT 1 FROM inventory_batches b
                        WHERE b.source_po_item_id = x.purchase_order_item_id
                          AND b.created_at > x.created_at)
     )
  -- Stock on a shipped cycle exists only by being received from a delivery
  -- (§3). The backfill links every older batch; a batch without one was
  -- received some other way.
  UNION ALL SELECT 12.6, 'a batch on a cycle with legs that came from no delivery',
         count(*) FROM inventory_batches b
   WHERE b.source_delivery_line_id IS NULL
     -- Leftovers moved in from another cycle (§8, L5) came from a delivery of the cycle that gave them.
     AND b.transferred_from_batch_id IS NULL
     AND EXISTS (SELECT 1 FROM shipping_legs l WHERE l.cycle_id = b.cycle_id)
  -- A delivery line is received in as many goes as it takes, never past what
  -- it brought (§3, 2026-10-10). Two receipts racing past each other are the
  -- way this would happen; a receipt locks the cycle row against it.
  UNION ALL SELECT 12.7, 'a delivery line received more than it brought',
         count(*) FROM shipment_delivery_lines dl
   WHERE (SELECT coalesce(sum(b.received_qty), 0) FROM inventory_batches b
           WHERE b.source_delivery_line_id = dl.id) > dl.qty
  -- Compensation recovers a loss, it does not make a profit on one (§6,
  -- 2026-10-10): refunds on a loss, each in EGP to the cent as its ledger row
  -- holds it, never total more than the loss cost. A loss refund locks the
  -- cycle row, so two sent at once cannot both fit under the cap. (No
  -- apostrophes in these comments: bash 3.2 reads them as quotes here.)
  UNION ALL SELECT 12.8, 'refunds on a loss exceed its cost',
         count(*) FROM shipment_losses x
   WHERE (SELECT coalesce(sum(round(r.amount * r.fx_rate_to_egp, 2)), 0)
            FROM supplier_refunds r
           WHERE r.shipment_loss_id = x.id
             AND r.reversed_at IS NULL) > x.cost_egp
  -- An undone refund (B5b, 9) is balanced in the ledger: its inflow has a
  -- reversal pointing back at it. Otherwise the money handed back never left
  -- the books and the cycle still shows the recovery.
  UNION ALL SELECT 12.9, 'an undone refund whose ledger inflow was not balanced',
         count(*) FROM supplier_refunds r
    JOIN financial_transactions f
      ON f.related_type = 'SUPPLIER_REFUND' AND f.related_id = r.id
     AND f.reversal_of_id IS NULL
   WHERE r.reversed_at IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM financial_transactions v
                      WHERE v.reversal_of_id = f.id)
  -- Goods leave in departures (L8, 2026-10-12). A leg can only send on what
  -- entered it: the order, for the first leg; what the leg before delivered,
  -- for a later one. (No apostrophes in these comments: bash 3.2.)
  UNION ALL SELECT 12.91, 'a leg sent off more of a product than entered it',
         count(*) FROM (
           WITH legs AS (
             SELECT l.id,
                    lag(l.id) OVER (PARTITION BY l.cycle_id ORDER BY l.sequence) AS prev_id
               FROM shipping_legs l
           ), departed AS (
             SELECT d.leg_id, dl.purchase_order_item_id AS item_id, sum(dl.qty) AS qty
               FROM shipment_departure_lines dl JOIN shipment_departures d ON d.id = dl.departure_id
              GROUP BY d.leg_id, dl.purchase_order_item_id
           )
           SELECT 1 FROM departed p
             JOIN legs g ON g.id = p.leg_id
             JOIN purchase_order_items poi ON poi.id = p.item_id
            WHERE p.qty > CASE
                    WHEN g.prev_id IS NULL THEN poi.ordered_qty
                    ELSE coalesce((SELECT sum(dl.qty) FROM shipment_delivery_lines dl
                                     JOIN shipment_deliveries d ON d.id = dl.delivery_id
                                    WHERE d.leg_id = g.prev_id
                                      AND dl.purchase_order_item_id = p.item_id), 0)
                  END
         ) over_departed
  -- Only what left can arrive or be lost on the way. Legs with no departure
  -- row at all are the B1 backfill (an arrival date and no departure date)
  -- and are left out: they predate departures.
  UNION ALL SELECT 12.92, 'a leg delivered more of a product than left on it',
         count(*) FROM (
           SELECT 1 FROM shipment_deliveries d
             JOIN shipment_delivery_lines dl ON dl.delivery_id = d.id
            WHERE EXISTS (SELECT 1 FROM shipment_departures x WHERE x.leg_id = d.leg_id)
            GROUP BY d.leg_id, dl.purchase_order_item_id
           HAVING sum(dl.qty) > coalesce((SELECT sum(xl.qty) FROM shipment_departure_lines xl
                                            JOIN shipment_departures x ON x.id = xl.departure_id
                                           WHERE x.leg_id = d.leg_id
                                             AND xl.purchase_order_item_id = dl.purchase_order_item_id), 0)
         ) over_arrived
  -- The departure date on a leg is a reading of its first departure, written
  -- by every change; a leg whose date disagrees was written some other way.
  UNION ALL SELECT 12.93, 'a leg whose departure date is not its first departure',
         count(*) FROM shipping_legs l
   WHERE (l.departed_on AT TIME ZONE 'Africa/Cairo')::date
         IS DISTINCT FROM (SELECT min(d.departed_on) FROM shipment_departures d WHERE d.leg_id = l.id)
  -- A UAE handover (2026-11-20) carries exactly what arrived from it and what
  -- was marked lost at its All arrived: its lines are written from those, so
  -- any other total was written some other way.
  UNION ALL SELECT 12.94, 'a handover carrying other than its arrivals and losses',
         count(*) FROM shipment_departures d
   WHERE d.handover
     AND COALESCE((SELECT sum(x.qty) FROM shipment_departure_lines x WHERE x.departure_id = d.id), 0)
         <> COALESCE((SELECT sum(y.qty) FROM shipment_deliveries v JOIN shipment_delivery_lines y ON y.delivery_id = v.id WHERE v.departure_id = d.id), 0)
          + COALESCE((SELECT sum(z.qty) FROM shipment_losses z WHERE z.departure_id = d.id), 0)
  -- More pieces arrived or lost from a counted handover than it held.
  UNION ALL SELECT 12.95, 'a handover that brought more than its count',
         count(*) FROM shipment_departures d
   WHERE d.handover AND d.pieces IS NOT NULL
     AND COALESCE((SELECT sum(x.qty) FROM shipment_departure_lines x WHERE x.departure_id = d.id), 0) > d.pieces
  -- Goods damaged in storage (2026-11-28): records of a damage, as a damage
  -- writes them. A day after today in Cairo cannot have happened yet.
  UNION ALL SELECT 12.96, 'a damage in storage dated in the future',
         count(*) FROM stock_damages
   WHERE damaged_on > (now() AT TIME ZONE 'Africa/Cairo')::date
  -- Every unit ordered is received or lost once; a damaged unit was received,
  -- so a line can never have more damaged than it received.
  UNION ALL SELECT 12.97, 'order line: received plus lost plus damaged is more than was ordered',
         count(*) FROM purchase_order_items poi
   WHERE coalesce((SELECT sum(b.received_qty) FROM inventory_batches b
                    WHERE b.source_po_item_id = poi.id), 0)
       + coalesce((SELECT sum(x.qty) FROM shipment_losses x
                    WHERE x.purchase_order_item_id = poi.id), 0)
       > poi.ordered_qty
      OR coalesce((SELECT sum(d.qty) FROM stock_damages d
                     JOIN inventory_batches b ON b.id = d.batch_id
                    WHERE b.source_po_item_id = poi.id AND d.undone_at IS NULL), 0)
       > coalesce((SELECT sum(b.received_qty) FROM inventory_batches b
                    WHERE b.source_po_item_id = poi.id), 0)
  -- A batch can only have lost to damage what it held: what it received or
  -- was moved in with.
  UNION ALL SELECT 12.98, 'a batch with more damaged than it ever received',
         count(*) FROM inventory_batches b
   WHERE (SELECT coalesce(sum(d.qty), 0) FROM stock_damages d
           WHERE d.batch_id = b.id AND d.undone_at IS NULL) > b.received_qty
  -- An undone damage put its units back on the shelf: its WRITE_OFF has an
  -- ADJUSTMENT of the same size pointing at it. One without was undone some
  -- other way, and its units are still off the shelf.
  UNION ALL SELECT 12.99, 'an undone damage whose units are still off the shelf',
         count(*) FROM stock_damages d
   WHERE d.undone_at IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM inventory_movements m
                      WHERE m.reference_type = 'STOCK_DAMAGE' AND m.reference_id = d.id
                        AND m.movement_type = 'ADJUSTMENT' AND m.qty_delta = d.qty)
  -- And a damage that stands has taken its units off: its WRITE_OFF exists.
  UNION ALL SELECT 12.991, 'a damage in storage with no write-off movement',
         count(*) FROM stock_damages d
   WHERE NOT EXISTS (SELECT 1 FROM inventory_movements m
                      WHERE m.reference_type = 'STOCK_DAMAGE' AND m.reference_id = d.id
                        AND m.movement_type = 'WRITE_OFF' AND m.qty_delta = -d.qty)
  -- 13 used to be "payment attached to no order at all". Money kept as
  -- a balance (section 7c, 2026-12-30) is on no order and is right.
  -- These ask what a balance cannot do instead.
  UNION ALL SELECT 13, 'more of a payment used and given back than came in',
         count(*) FROM payments p
   WHERE p.amount < (SELECT coalesce(sum(a.amount),0) FROM payment_allocations a WHERE a.payment_id=p.id)
                  + (SELECT coalesce(sum(b.amount),0) FROM balance_give_back_parts b
                      JOIN balance_give_backs g ON g.id = b.give_back_id
                     WHERE b.payment_id = p.id AND g.status = 'RECORDED')
  UNION ALL SELECT 13.01, 'walk-in money kept as a balance',
         count(*) FROM payments p JOIN customers c ON c.id = p.customer_id
   WHERE c.is_walk_in AND p.status = 'RECORDED'
     AND p.amount > (SELECT coalesce(sum(a.amount),0) FROM payment_allocations a WHERE a.payment_id=p.id)
  UNION ALL SELECT 13.02, 'balance used before the money came in, or on a day that has not arrived',
         count(*) FROM payment_allocations a JOIN payments p ON p.id = a.payment_id
   WHERE a.applied_on < p.received_on
      OR a.applied_on > (now() AT TIME ZONE 'Africa/Cairo')::date
  UNION ALL SELECT 13.03, 'money given back that its payments do not add up to',
         count(*) FROM balance_give_backs g
   WHERE g.amount <> (SELECT coalesce(sum(b.amount),0) FROM balance_give_back_parts b WHERE b.give_back_id = g.id)
  UNION ALL SELECT 13.04, 'money given back out of another customer''s, a reversed or a later payment',
         count(*) FROM balance_give_back_parts b
         JOIN balance_give_backs g ON g.id = b.give_back_id
         JOIN payments p ON p.id = b.payment_id
   WHERE g.status = 'RECORDED'
     AND (p.customer_id <> g.customer_id OR p.status <> 'RECORDED' OR p.received_on > g.given_on)
  UNION ALL SELECT 13.05, 'money given back whose ledger rows do not match it',
         count(*) FROM balance_give_backs g
   WHERE (SELECT coalesce(sum(CASE WHEN f.direction = 'OUTFLOW' THEN f.amount ELSE -f.amount END), 0)
            FROM financial_transactions f
           WHERE f.related_type = 'BALANCE_GIVE_BACK' AND f.related_id = g.id)
      <> CASE WHEN g.status = 'RECORDED' THEN g.amount ELSE 0 END
  -- The other direction of 13: money on an order that no payment put there.
  -- The demo seed wrote orders as PAID and PARTIALLY_PAID with no payment at
  -- all, so the order said 45,000 had come in while Payments was empty and
  -- Collected read 0.00. What an order has been paid (total less outstanding)
  -- must equal what live payments have allocated to it; a reversed payment
  -- gives its allocation back to outstanding, so it is left out. An order with
  -- a credit-note return is skipped: the credit lowers outstanding with no
  -- allocation, clamped at zero, so its paid figure cannot be rebuilt here.
  -- A price lowered after the sale (§4, 2026-10-22) lowers outstanding with no
  -- allocation too, never below zero, so it is added back exactly.
  UNION ALL SELECT 13.1, 'order shows money paid that no payment allocated to it',
         count(*) FROM sale_orders o
   WHERE o.status NOT IN ('DRAFT', 'CANCELLED')
     AND NOT EXISTS (
       SELECT 1 FROM sale_returns r
        WHERE r.sale_order_id = o.id AND r.refund_method = 'CREDIT_NOTE'
     )
     AND o.total - o.outstanding - (
       SELECT coalesce(sum(pa.amount_egp), 0) FROM sale_price_adjustments pa
        WHERE pa.sale_order_id = o.id
     ) <> (
       SELECT coalesce(sum(a.amount), 0) FROM payment_allocations a
         JOIN payments p ON p.id = a.payment_id
        WHERE a.sale_order_id = o.id AND p.status <> 'REVERSED'
     )
  -- The per-batch shares of a price adjustment must add up to it (§4, 2026-10-22).
  -- (No apostrophe in these comments: macOS bash 3.2 reads one inside a
  -- heredoc inside $(...) as an open quote and the whole script fails to parse.)
  UNION ALL SELECT 13.2, 'price adjustment whose batch shares do not add up to it',
         count(*) FROM sale_price_adjustments pa
   WHERE pa.amount_egp <> (
           SELECT coalesce(sum(i.amount_egp), 0) FROM sale_price_adjustment_items i
            WHERE i.adjustment_id = pa.id)
      OR pa.qty <> (
           SELECT coalesce(sum(i.qty), 0) FROM sale_price_adjustment_items i
            WHERE i.adjustment_id = pa.id)
      OR pa.new_unit_price < 0 OR pa.new_unit_price >= pa.previous_unit_price
  -- A remainder (2026-12-01) is left out of 14 and 14.1: there a contribution
  -- is the capital share fixed when it was kept open, and the ledger holds
  -- what has arrived of it. 14.2 to 14.7 check it instead.
  UNION ALL SELECT 14, 'partner capital declared but never recorded as arriving',
         count(*) FROM cycle_participants cp
           JOIN import_cycles c ON c.id = cp.cycle_id AND c.kind = 'MAIN'
   WHERE cp.contribution_amount > 0
     AND NOT EXISTS (
       SELECT 1 FROM financial_transactions f
        WHERE f.related_type='CYCLE_PARTICIPANT' AND f.related_id=cp.id
     )
  UNION ALL SELECT 14.1, 'ledger contributions disagree with the participant rows',
         count(*) FROM (
           SELECT cp.id
             FROM cycle_participants cp
             JOIN import_cycles c ON c.id = cp.cycle_id AND c.kind = 'MAIN'
             LEFT JOIN (
               SELECT related_id,
                      sum(CASE WHEN direction='INFLOW' THEN amount ELSE -amount END) AS net
                 FROM financial_transactions
                WHERE related_type='CYCLE_PARTICIPANT'
                GROUP BY related_id
             ) f ON f.related_id = cp.id
            WHERE cp.contribution_amount <> COALESCE(f.net, 0)
         ) drifted
  -- A remainder: what arrived of a capital share is never below nothing nor
  -- above the share; before its parent is paid nothing has arrived; once paid,
  -- what arrived is at least what the payout left in.
  UNION ALL SELECT 14.2, 'remainder capital arrived outside its share or before the parent was paid',
         count(*) FROM (
           SELECT cp.id
             FROM cycle_participants cp
             JOIN import_cycles c ON c.id = cp.cycle_id AND c.kind = 'REMAINDER'
             LEFT JOIN (
               SELECT related_id,
                      sum(CASE WHEN direction='INFLOW' THEN amount ELSE -amount END) AS net
                 FROM financial_transactions
                WHERE related_type='CYCLE_PARTICIPANT'
                GROUP BY related_id
             ) f ON f.related_id = cp.id
            WHERE COALESCE(f.net, 0) < 0
               OR COALESCE(f.net, 0) > cp.contribution_amount
               OR (c.funded_by_settlement_id IS NULL AND COALESCE(f.net, 0) <> 0)
               OR (c.funded_by_settlement_id IS NOT NULL
                   AND COALESCE(f.net, 0) < COALESCE(cp.left_in_egp, 0))
         ) outside
  -- An open remainder: its capital shares add up to its capital, the goods
  -- kept open at cost and the costs the move carried (owner 2026-12-01).
  UNION ALL SELECT 14.3, 'remainder capital shares do not add up to its capital',
         count(*) FROM import_cycles c
           JOIN stock_transfers t ON t.id = c.remainder_transfer_id
   WHERE c.kind = 'REMAINDER' AND c.status <> 'CANCELLED'
     AND COALESCE((SELECT sum(cp.contribution_amount) FROM cycle_participants cp
                    WHERE cp.cycle_id = c.id), 0)
         <> round(COALESCE((SELECT sum(l.qty * l.unit_cost_egp) FROM stock_transfer_lines l
                             WHERE l.transfer_id = t.id), 0), 2) + t.carried_total_egp
  -- Once its parent is paid, all of a remainder capital is in, less only what
  -- a payout too small could not leave (the part still owed).
  UNION ALL SELECT 14.4, 'remainder funded by a payout that is not its parent paid settlement',
         count(*) FROM import_cycles c
           LEFT JOIN settlements s ON s.id = c.funded_by_settlement_id
   WHERE c.funded_by_settlement_id IS NOT NULL
     AND (c.kind <> 'REMAINDER' OR s.status <> 'PAID' OR s.cycle_id <> c.parent_cycle_id)
  UNION ALL SELECT 14.5, 'parent paid but its open remainder never funded',
         count(*) FROM import_cycles c
   WHERE c.kind = 'REMAINDER' AND c.status <> 'CANCELLED'
     AND c.funded_by_settlement_id IS NULL
     AND EXISTS (SELECT 1 FROM settlements s
                  WHERE s.cycle_id = c.parent_cycle_id AND s.status = 'PAID')
  -- A remainder has exactly one parent, a main cycle, no purchase order and no
  -- leg of its own, and was kept open by a move from that parent; a parent
  -- has at most one open remainder.
  UNION ALL SELECT 14.6, 'remainder without one main parent, or with orders, legs or a foreign move',
         count(*) FROM import_cycles c
           LEFT JOIN import_cycles p ON p.id = c.parent_cycle_id
           LEFT JOIN stock_transfers t ON t.id = c.remainder_transfer_id
   WHERE (c.kind = 'REMAINDER'
          AND (p.id IS NULL OR p.kind <> 'MAIN'
               OR t.id IS NULL OR t.from_cycle_id <> p.id OR t.to_cycle_id <> c.id
               OR EXISTS (SELECT 1 FROM purchase_orders o WHERE o.cycle_id = c.id)
               OR EXISTS (SELECT 1 FROM shipping_legs g WHERE g.cycle_id = c.id)))
      OR (c.kind = 'MAIN' AND c.parent_cycle_id IS NOT NULL)
  UNION ALL SELECT 14.7, 'a cycle with more than one open remainder',
         count(*) FROM (
           SELECT parent_cycle_id FROM import_cycles
            WHERE kind = 'REMAINDER' AND status <> 'CANCELLED'
            GROUP BY parent_cycle_id HAVING count(*) > 1
         ) twice
  UNION ALL SELECT 15, 'a shop account is a participant on a cycle',
         count(*) FROM cycle_participants cp
           JOIN users u ON u.id = COALESCE(cp.partner_user_id, cp.investor_user_id)
          WHERE u.role = 'SHOP_OWNER_PORTAL'
  -- A walk-in sale is paid on the spot and is never a draft (§4, 2026-10-11).
  UNION ALL SELECT 16, 'the walk-in record owes money or holds a draft',
         count(*) FROM sale_orders o
           JOIN customers c ON c.id = o.customer_id
          WHERE c.is_walk_in
            AND (o.status = 'DRAFT'
                 OR (o.status IN ('CONFIRMED', 'PARTIALLY_PAID') AND o.outstanding > 0))
  UNION ALL SELECT 16.1, 'the walk-in record can sign in',
         count(*) FROM customers WHERE is_walk_in AND shop_owner_user_id IS NOT NULL
  -- A PO reference has no unique index; two orders placed at once were both
  -- given the same one until F9 (2026-10-11). Zero here, on production too,
  -- is what would let a unique index be added safely.
  UNION ALL SELECT 17, 'two purchase orders share a reference',
         count(*) FROM (
           SELECT reference FROM purchase_orders GROUP BY reference HAVING count(*) > 1
         ) shared
  -- RETURNED means every sold unit came back (§5). Until 2026-10-11 a return
  -- counted its own lines twice, so bringing back half an order marked it
  -- RETURNED — and a RETURNED order owes nothing, so what the shop still owed
  -- on the other half vanished from its balance. Found by the statement
  -- invariant (34, TC-INV-26). An order here needs its status put back.
  UNION ALL SELECT 18, 'order marked returned with units never returned',
         count(*) FROM sale_orders o
   WHERE o.status = 'RETURNED'
     AND EXISTS (
           SELECT 1 FROM sale_items i
            WHERE i.sale_order_id = o.id
              AND coalesce((SELECT sum(ri.qty) FROM sale_return_items ri
                             WHERE ri.sale_item_id = i.id), 0) < i.quantity)
  -- A friend who paid a supplier (§18, L1 2026-10-11): what standing
  -- repayments cleared can never exceed what he paid — a debt below zero
  -- means he was repaid twice.
  UNION ALL SELECT 19, 'friend repaid more than he paid (debt below zero)',
         count(*) FROM lender_financings f
   WHERE (SELECT coalesce(sum(r.cleared), 0) FROM lender_repayments r
           WHERE r.financing_id = f.id AND r.reversed_at IS NULL) > f.amount
  -- Compared in pounds, exactly (2026-10-16): friends may pay in different
  -- currencies, each at the rate on the day he paid. The cap is the cycle
  -- cost (§18, owner 2026-10-16): every orders goods, every leg, and the
  -- manual expenses charged to the cycle (type EXPENSE, a reversal taking
  -- its row back off). A leg corrected down or a fee reversed after he paid
  -- can trip this legitimately — look at that cycle, do not "fix" the payment.
  UNION ALL SELECT 19.1, 'friends paid more towards a cycle than its cost',
         count(*) FROM import_cycles c
   WHERE (SELECT coalesce(sum(f.amount * f.fx_rate_to_egp), 0) FROM lender_financings f
           WHERE f.cycle_id = c.id AND f.removed_at IS NULL)
       > (SELECT coalesce(sum(i.line_total * o.fx_rate_to_egp), 0)
            FROM purchase_orders o JOIN purchase_order_items i ON i.purchase_order_id = o.id
           WHERE o.cycle_id = c.id)
       + (SELECT coalesce(sum(CASE l.cost_basis
                                WHEN 'PER_PIECE' THEN coalesce(l.rate_per_unit, 0) * coalesce(l.chargeable_pieces, 0)
                                WHEN 'PER_WEIGHT' THEN coalesce(l.rate_per_unit, 0) * coalesce(l.chargeable_weight_kg, 0)
                                ELSE coalesce(l.amount, 0) END * l.fx_rate_to_egp), 0)
            FROM shipping_legs l WHERE l.cycle_id = c.id)
       + (SELECT coalesce(sum(CASE WHEN t.direction = 'OUTFLOW' THEN t.amount ELSE -t.amount END), 0)
            FROM financial_transactions t
           WHERE t.cycle_id = c.id AND t.type = 'EXPENSE'
             AND (t.direction = 'OUTFLOW' OR t.reversal_of_id IS NOT NULL))
  -- What he paid in pounds is his amount at his own rate, half up.
  UNION ALL SELECT 19.6, 'friend''s payment whose pounds are not its amount at its rate',
         count(*) FROM lender_financings
   WHERE amount_egp <> round(amount * fx_rate_to_egp, 2)
  UNION ALL SELECT 19.2, 'repayment to a friend dated in the future or before he paid',
         count(*) FROM lender_repayments r JOIN lender_financings f ON f.id = r.financing_id
   WHERE r.paid_on > (now() AT TIME ZONE 'Africa/Cairo')::date OR r.paid_on < f.paid_on
  UNION ALL SELECT 19.3, 'friend''s payment or repayment with no ledger row',
         (SELECT count(*) FROM lender_financings f
           WHERE NOT EXISTS (SELECT 1 FROM financial_transactions t WHERE t.id = f.ledger_transaction_id))
       + (SELECT count(*) FROM lender_repayments r
           WHERE NOT EXISTS (SELECT 1 FROM financial_transactions t WHERE t.id = r.ledger_transaction_id))
  UNION ALL SELECT 19.4, 'ledger points at a friend''s payment or repayment that does not exist',
         count(*) FROM financial_transactions t
   WHERE (t.related_type = 'LENDER_FINANCING'
          AND NOT EXISTS (SELECT 1 FROM lender_financings f WHERE f.id = t.related_id))
      OR (t.related_type = 'LENDER_REPAYMENT'
          AND NOT EXISTS (SELECT 1 FROM lender_repayments r WHERE r.id = t.related_id))
  UNION ALL SELECT 19.5, 'cycle settled or closed while a friend is still owed',
         count(*) FROM lender_financings f JOIN import_cycles c ON c.id = f.cycle_id
   WHERE f.removed_at IS NULL AND c.status IN ('SETTLEMENT', 'CLOSED')
     AND f.amount > (SELECT coalesce(sum(r.cleared), 0) FROM lender_repayments r
                      WHERE r.financing_id = f.id AND r.reversed_at IS NULL)
  -- Leftovers moved to another cycle at their cost (§8, L5, 2026-10-11).
  UNION ALL SELECT 20, 'moved stock re-priced (its batch cost differs from the source batch)',
         count(*) FROM stock_transfer_lines l
           JOIN stock_transfers t ON t.id = l.transfer_id
           JOIN inventory_batches d ON d.id = l.dest_batch_id
           JOIN inventory_batches s ON s.id = l.source_batch_id
   WHERE t.status = 'ACTIVE'
     AND (d.landed_unit_cost_egp <> s.landed_unit_cost_egp OR l.unit_cost_egp <> s.landed_unit_cost_egp)
  UNION ALL SELECT 20.1, 'transfer that stands with no moved batch, or a batch of another size',
         count(*) FROM stock_transfer_lines l
           JOIN stock_transfers t ON t.id = l.transfer_id
           LEFT JOIN inventory_batches d ON d.id = l.dest_batch_id
   WHERE t.status = 'ACTIVE'
     AND (d.id IS NULL OR d.received_qty <> l.qty OR d.cycle_id <> t.to_cycle_id)
  UNION ALL SELECT 20.2, 'transfer whose ledger pair does not match its lines',
         count(*) FROM stock_transfers t
   WHERE (SELECT coalesce(sum(CASE WHEN f.direction = 'INFLOW' THEN f.amount ELSE -f.amount END), 0)
            FROM financial_transactions f
           WHERE f.related_type = 'STOCK_TRANSFER' AND f.related_id = t.id AND f.cycle_id = t.from_cycle_id
             AND f.category = 'cycle_transfer')
       <> CASE WHEN t.status = 'ACTIVE'
               THEN (SELECT coalesce(sum(l.cost_egp), 0) FROM stock_transfer_lines l WHERE l.transfer_id = t.id)
               ELSE 0 END
      OR (SELECT coalesce(sum(CASE WHEN f.direction = 'OUTFLOW' THEN f.amount ELSE -f.amount END), 0)
            FROM financial_transactions f
           WHERE f.related_type = 'STOCK_TRANSFER' AND f.related_id = t.id AND f.cycle_id = t.to_cycle_id
             AND f.category = 'cycle_transfer')
       <> CASE WHEN t.status = 'ACTIVE'
               THEN (SELECT coalesce(sum(l.cost_egp), 0) FROM stock_transfer_lines l WHERE l.transfer_id = t.id)
               ELSE 0 END
  UNION ALL SELECT 20.3, 'transfer dated in the future, or from a cycle to itself',
         count(*) FROM stock_transfers
   WHERE moved_on > (now() AT TIME ZONE 'Africa/Cairo')::date OR from_cycle_id = to_cycle_id
  UNION ALL SELECT 20.4, 'stock moved into a cycle that is cancelled',
         count(*) FROM stock_transfers t JOIN import_cycles c ON c.id = t.to_cycle_id
   WHERE t.status = 'ACTIVE' AND c.status = 'CANCELLED'
  UNION ALL SELECT 20.5, 'ledger points at a transfer that does not exist',
         count(*) FROM financial_transactions f
   WHERE f.related_type = 'STOCK_TRANSFER'
     AND NOT EXISTS (SELECT 1 FROM stock_transfers t WHERE t.id = f.related_id)
  -- A move that carried its share of the giving cycle costs (8, owner
  -- 2026-12-01): its stored lines add up to its carried total, and its
  -- cycle_carried_cost pair is that total on both sides while it stands
  -- and nothing once undone (the giving side signed as costs recovered).
  UNION ALL SELECT 20.6, 'carried cost lines do not add up to the transfer carried total',
         count(*) FROM stock_transfers t
   WHERE t.carried_total_egp
       <> (SELECT coalesce(sum(c.carried_egp), 0) FROM stock_transfer_carried_costs c
            WHERE c.transfer_id = t.id)
  UNION ALL SELECT 20.7, 'carried costs ledger pair does not match the transfer carried total',
         count(*) FROM stock_transfers t
   WHERE (SELECT coalesce(sum(CASE WHEN f.direction = 'INFLOW' THEN f.amount ELSE -f.amount END), 0)
            FROM financial_transactions f
           WHERE f.related_type = 'STOCK_TRANSFER' AND f.related_id = t.id AND f.cycle_id = t.from_cycle_id
             AND f.category = 'cycle_carried_cost')
       <> CASE WHEN t.status = 'ACTIVE' THEN t.carried_total_egp ELSE 0 END
      OR (SELECT coalesce(sum(CASE WHEN f.direction = 'OUTFLOW' THEN f.amount ELSE -f.amount END), 0)
            FROM financial_transactions f
           WHERE f.related_type = 'STOCK_TRANSFER' AND f.related_id = t.id AND f.cycle_id = t.to_cycle_id
             AND f.category = 'cycle_carried_cost')
       <> CASE WHEN t.status = 'ACTIVE' THEN t.carried_total_egp ELSE 0 END
  -- Units out at a shop moved with the leftovers (8, owner 2026-12-01): while
  -- the move stands, the draw it moved is never on a batch of the giving
  -- cycle (it is on the moved batch, or bought, returned or written off).
  UNION ALL SELECT 20.8, 'a moved samples draw points back at the giving cycle while the move stands',
         count(*) FROM stock_transfer_lines l
           JOIN stock_transfers t ON t.id = l.transfer_id
           JOIN sale_item_allocations a ON a.id = l.sample_allocation_id
           JOIN inventory_batches b ON b.id = a.inventory_batch_id
   WHERE t.status = 'ACTIVE' AND b.cycle_id = t.from_cycle_id
  -- A manual entry (§9, L6 2026-10-11): the kind fixes the direction, the
  -- amount is above zero and the day has arrived. Rows from before L6 have no
  -- occurred_on and were free text, so they are left alone.
  UNION ALL SELECT 21, 'manual ledger entry or delivery fee with the wrong direction, no amount or a future date',
         count(*) FROM financial_transactions t
   WHERE t.occurred_on IS NOT NULL AND t.reversal_of_id IS NULL
     AND t.type IN ('EXPENSE', 'OTHER_INCOME', 'DELIVERY_FEE')
     AND ((t.type = 'EXPENSE' AND t.direction <> 'OUTFLOW')
       OR (t.type IN ('OTHER_INCOME', 'DELIVERY_FEE') AND t.direction <> 'INFLOW')
       OR t.amount <= 0
       OR t.occurred_on > (now() AT TIME ZONE 'Africa/Cairo')::date)
  -- Running costs taken from payouts (§8, L7 2026-10-12). A cost is charged
  -- once in total: what stands against it never exceeds it, net of any
  -- reversal; a charge stands only on a paid settlement and only on a cost
  -- with no cycle; and what the lines of a settlement say was taken is what its
  -- charges say.
  UNION ALL SELECT 22, 'running cost charged more than it cost',
         count(*) FROM (
           SELECT c.cost_entry_id
             FROM running_cost_charges c
             JOIN financial_transactions f ON f.id = c.cost_entry_id
            WHERE c.released_at IS NULL
            GROUP BY c.cost_entry_id, f.amount
           HAVING sum(c.amount) > f.amount - coalesce((
             SELECT sum(r.amount) FROM financial_transactions r
              WHERE r.reversal_of_id = c.cost_entry_id), 0)
             -- What a settled cycle bore of it (2026-11-08 to 2026-12-22) is not
             -- for the partners to pay again.
             - coalesce((
             SELECT sum(a.amount_egp) FROM running_cost_allocations a
              WHERE a.cost_entry_id = c.cost_entry_id
                AND EXISTS (SELECT 1 FROM settlements st WHERE st.cycle_id = a.cycle_id
                               AND st.status IN ('APPROVED','PAID'))), 0)
         ) over_charged
  UNION ALL SELECT 22.1, 'running-cost charge standing on a settlement that is not paid',
         count(*) FROM running_cost_charges c JOIN settlements s ON s.id = c.settlement_id
   WHERE c.released_at IS NULL AND s.status <> 'PAID'
  UNION ALL SELECT 22.2, 'running-cost charge against a cost charged to a cycle',
         count(*) FROM running_cost_charges c
         JOIN financial_transactions f ON f.id = c.cost_entry_id
   WHERE f.cycle_id IS NOT NULL
  -- Fixed shares (review 2026-10-12): they add up to the cost, and nobody is
  -- charged more of a cost than his own fixed share.
  UNION ALL SELECT 22.4, 'running cost whose fixed shares do not add up to it',
         count(*) FROM (
           SELECT x.cost_entry_id FROM running_cost_shares x
             JOIN financial_transactions f ON f.id = x.cost_entry_id
            GROUP BY x.cost_entry_id, f.amount
           HAVING sum(x.amount) <> f.amount
         ) uneven
  UNION ALL SELECT 22.5, 'partner charged more of a running cost than his fixed share',
         count(*) FROM (
           SELECT c.cost_entry_id, c.partner_user_id
             FROM running_cost_charges c
             LEFT JOIN running_cost_shares x
               ON x.cost_entry_id = c.cost_entry_id AND x.partner_user_id = c.partner_user_id
            WHERE c.released_at IS NULL
            GROUP BY c.cost_entry_id, c.partner_user_id, x.amount
           HAVING sum(c.amount) > coalesce(x.amount, 0)
         ) over_share
  UNION ALL SELECT 22.6, 'running cost charged to someone who is not a core partner on that cycle',
         count(*) FROM running_cost_charges c
         JOIN settlements st ON st.id = c.settlement_id
   WHERE NOT EXISTS (SELECT 1 FROM cycle_participants p
                      WHERE p.cycle_id = st.cycle_id AND p.participant_type = 'CORE_PARTNER'
                        AND p.partner_user_id = c.partner_user_id)
  UNION ALL SELECT 22.3, 'settlement running-cost lines disagree with its charges',
         count(*) FROM settlements s
   WHERE s.status = 'PAID'
     AND coalesce((SELECT -sum(l.amount) FROM settlement_lines l
                   WHERE l.settlement_id = s.id AND l.component = 'RUNNING_COSTS'), 0)
      <> coalesce((SELECT sum(c.amount) FROM running_cost_charges c
                   WHERE c.settlement_id = s.id AND c.released_at IS NULL), 0)
  -- An Arabic name is searched through its stored key (section 3, 2026-10-15).
  -- The API writes the key with arabicSearchKey; arabic_search_key() is the
  -- same rule in SQL. A row here was written by a path that forgot the key,
  -- or the two definitions have drifted: either way search misses it.
  UNION ALL SELECT 23, 'product whose Arabic search key is not its Arabic name',
         count(*) FROM products
   WHERE name_ar_search IS DISTINCT FROM NULLIF(arabic_search_key(name_ar), '')
  -- A suppliers country is an ISO code (section 21, 2026-10-16). The API
  -- refuses anything else; a row here is free text from before the codes that
  -- the migration could not read ("Egypt (Cairo)"). Open the supplier on the
  -- Suppliers page and choose its country: the picker will not save it until
  -- one is chosen.
  UNION ALL SELECT 24, 'supplier whose country is not a country code',
         count(*) FROM suppliers WHERE country !~ '^[A-Z]{2}$'
  -- A sale carries its own day (section 4, 2026-10-16). A day that has not
  -- arrived is revenue in a period that has not happened.
  UNION ALL SELECT 25, 'sale dated on a day that has not arrived',
         count(*) FROM sale_orders
   WHERE (ordered_at AT TIME ZONE 'Africa/Cairo')::date > (now() AT TIME ZONE 'Africa/Cairo')::date
  -- A sale dated before the day it was entered draws only stock received by
  -- the end of its own day. A row here sold goods that had not arrived yet.
  UNION ALL SELECT 25.1, 'back-dated sale drew stock received after its day',
         count(*) FROM sale_item_allocations a
         JOIN sale_items i ON i.id = a.sale_item_id
         JOIN sale_orders o ON o.id = i.sale_order_id
         JOIN inventory_batches b ON b.id = a.inventory_batch_id
   WHERE (o.ordered_at AT TIME ZONE 'Africa/Cairo')::date < (o.created_at AT TIME ZONE 'Africa/Cairo')::date
     AND (b.created_at AT TIME ZONE 'Africa/Cairo')::date > (o.ordered_at AT TIME ZONE 'Africa/Cairo')::date
  -- Money cannot pay for a sale that had not happened yet (section 7a,
  -- 2026-10-16).
  UNION ALL SELECT 25.2, 'payment allocated to a sale made after it was received',
         count(*) FROM payment_allocations a
         JOIN payments p ON p.id = a.payment_id
         JOIN sale_orders o ON o.id = a.sale_order_id
   WHERE coalesce(a.applied_on, p.received_on) < (o.ordered_at AT TIME ZONE 'Africa/Cairo')::date
  -- Received stock carries the day it was counted in (section 3, 2026-10-16),
  -- never before the delivery that brought it reached Egypt.
  UNION ALL SELECT 25.3, 'stock received before its delivery arrived',
         count(*) FROM inventory_batches b
   WHERE b.arrived_on IS NOT NULL
     AND (b.created_at AT TIME ZONE 'Africa/Cairo')::date < b.arrived_on
  UNION ALL SELECT 25.4, 'stock received on a day that has not arrived',
         count(*) FROM inventory_batches
   WHERE (created_at AT TIME ZONE 'Africa/Cairo')::date > (now() AT TIME ZONE 'Africa/Cairo')::date
  -- Samples left at a shop are not a sale (section 4, samples at shops,
  -- 2026-10-18): open, returned or written off, they are worth nothing as a
  -- sale and owe nothing, and no money is ever allocated to them.
  UNION ALL SELECT 26, 'samples order with a total, a balance or money allocated',
         count(*) FROM sale_orders o
   WHERE o.status IN ('SAMPLES', 'SAMPLES_RETURNED', 'SAMPLES_WRITTEN_OFF', 'SAMPLES_BOUGHT')
     AND (o.total <> 0 OR o.outstanding <> 0
          OR EXISTS (SELECT 1 FROM payment_allocations a WHERE a.sale_order_id = o.id))
  -- Units at a shop are counted from the allocations of the open samples order:
  -- they must be exactly the units on its lines, or "Samples" lies.
  UNION ALL SELECT 26.1, 'open samples order whose batches do not hold its lines',
         count(*) FROM sale_items i
         JOIN sale_orders o ON o.id = i.sale_order_id
   WHERE o.status = 'SAMPLES'
     AND i.quantity <> coalesce((SELECT sum(a.qty) FROM sale_item_allocations a
                                  WHERE a.sale_item_id = i.id), 0)
  UNION ALL SELECT 26.2, 'samples order with no day it was left',
         count(*) FROM sale_orders
   WHERE status IN ('SAMPLES', 'SAMPLES_RETURNED', 'SAMPLES_WRITTEN_OFF', 'SAMPLES_BOUGHT')
     AND samples_left_at IS NULL
  -- Samples into the current order (section 4, owner 2026-10-27): a sale line
  -- bought from samples takes them from a samples order of the same shop, and a
  -- samples order closed as bought has nothing left at the shop.
  UNION ALL SELECT 26.3, 'samples order closed as bought that still holds lines',
         count(*) FROM sale_orders o
   WHERE o.status = 'SAMPLES_BOUGHT'
     AND EXISTS (SELECT 1 FROM sale_items i WHERE i.sale_order_id = o.id)
  UNION ALL SELECT 26.4, 'sale line bought from another shop''s samples, or from an order that never was samples',
         count(*) FROM sale_items i
         JOIN sale_orders o ON o.id = i.sale_order_id
         JOIN sale_orders s ON s.id = i.from_samples_order_id
   WHERE s.customer_id <> o.customer_id OR s.samples_left_at IS NULL
  UNION ALL SELECT 26.5, 'confirmed sale line from samples that holds fewer units than it sold',
         count(*) FROM sale_items i
         JOIN sale_orders o ON o.id = i.sale_order_id
   WHERE i.from_samples_order_id IS NOT NULL
     AND o.status IN ('CONFIRMED', 'PARTIALLY_PAID', 'PAID')
     AND i.quantity <> coalesce((SELECT sum(a.qty) FROM sale_item_allocations a
                                  WHERE a.sale_item_id = i.id), 0)
  -- A branch is its owner's (§7, 2026-10-25): an order on another customer's
  -- branch would put one shop's sale on another's books.
  UNION ALL SELECT 27.1, 'sale order on another customer''s branch',
         count(*) FROM sale_orders o
         JOIN customer_branches b ON b.id = o.branch_id
   WHERE b.customer_id <> o.customer_id
  UNION ALL SELECT 27.2, 'customer with more than one default branch',
         count(*) FROM (SELECT customer_id FROM customer_branches
                         WHERE is_default GROUP BY customer_id HAVING count(*) > 1) d
  UNION ALL SELECT 27.3, 'archived branch that is the default',
         count(*) FROM customer_branches WHERE archived_at IS NOT NULL AND is_default
  -- A partner's running account never goes below zero (section 8, owner
  -- 2026-10-25); the balance is common/partner-account.ts's, in SQL.
  UNION ALL SELECT 28, 'partner account below zero',
         count(*) FROM (
           SELECT partner_user_id FROM partner_account_movements
            WHERE reversed_at IS NULL
            GROUP BY partner_user_id
           HAVING sum(CASE WHEN kind IN ('ADVANCE', 'PAYOUT_LEFT_IN', 'EXPENSE_PAID') THEN amount_egp ELSE -amount_egp END) < 0
         ) below
  UNION ALL SELECT 28.1, 'partner account movement dated on a day that has not arrived',
         count(*) FROM partner_account_movements
   WHERE occurred_on > (now() AT TIME ZONE 'Africa/Cairo')::date
  UNION ALL SELECT 28.2, 'contribution below what was drawn into it from accounts',
         count(*) FROM cycle_participants p
   WHERE p.contribution_amount < coalesce((SELECT sum(m.amount_egp) FROM partner_account_movements m
                                           WHERE m.participant_id = p.id AND m.kind = 'CONTRIBUTION'
                                             AND m.reversed_at IS NULL), 0)
  -- Each cycle's funding is its own (owner 2026-10-26): a contribution draws
  -- its cycle's advances, then untied money (payouts left in, less money
  -- taken out) — never another cycle's advance. Untied money below zero means
  -- one did; common/partner-account.ts's potsOf, in SQL.
  UNION ALL SELECT 28.6, 'contribution drew on an advance paid for another cycle',
         count(*) FROM (
           SELECT partner_user_id,
                  sum(CASE kind WHEN 'PAYOUT_LEFT_IN' THEN amount_egp
                                WHEN 'EXPENSE_PAID' THEN amount_egp
                                WHEN 'WITHDRAWAL' THEN -amount_egp ELSE 0 END) AS untied
             FROM partner_account_movements
            WHERE reversed_at IS NULL
            GROUP BY partner_user_id
         ) u
    LEFT JOIN (
           SELECT partner_user_id, sum(greatest(drawn - advanced, 0)) AS beyond
             FROM (SELECT partner_user_id, cycle_id,
                          sum(CASE WHEN kind = 'ADVANCE' THEN amount_egp ELSE 0 END) AS advanced,
                          sum(CASE WHEN kind = 'CONTRIBUTION' THEN amount_egp ELSE 0 END) AS drawn
                     FROM partner_account_movements
                    WHERE reversed_at IS NULL AND cycle_id IS NOT NULL
                      AND kind IN ('ADVANCE', 'CONTRIBUTION')
                    GROUP BY partner_user_id, cycle_id) per_cycle
            GROUP BY partner_user_id
         ) c USING (partner_user_id)
   WHERE u.untied - coalesce(c.beyond, 0) < 0
  -- "Paid by" on an expense (section 9, 2026-10-27): the credit of a partner for an
  -- expense he paid stands exactly while that expense does — same partner,
  -- same pounds, an expense row that is not itself an undo — and every
  -- expense named as paid by a partner has its credit.
  UNION ALL SELECT 28.3, 'expense credit in a partner account that no standing expense matches',
         count(*) FROM partner_account_movements m
         LEFT JOIN financial_transactions f ON f.id = m.expense_entry_id
   WHERE m.kind = 'EXPENSE_PAID'
     AND (f.id IS NULL
          OR f.reversal_of_id IS NOT NULL
          OR f.direction <> 'OUTFLOW'
          OR f.paid_by_user_id IS DISTINCT FROM m.partner_user_id
          OR f.amount <> m.amount_egp
          OR (m.reversed_at IS NULL) = EXISTS (SELECT 1 FROM financial_transactions r
                                                WHERE r.reversal_of_id = f.id))
  UNION ALL SELECT 28.4, 'expense paid by a partner with no credit in his account',
         count(*) FROM financial_transactions f
   WHERE f.paid_by_user_id IS NOT NULL AND f.reversal_of_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM partner_account_movements m
                      WHERE m.expense_entry_id = f.id AND m.kind = 'EXPENSE_PAID')
  UNION ALL SELECT 28.5, 'undo of a partner-paid expense that names another payer',
         count(*) FROM financial_transactions r
         JOIN financial_transactions f ON f.id = r.reversal_of_id
   WHERE r.paid_by_user_id IS DISTINCT FROM f.paid_by_user_id
  -- Profit taken before settlement (BUSINESS_LOGIC §8, 2026-11-08).
  -- Capital taken back early (same day) is a CAPITAL row, read alike.
  UNION ALL SELECT 29, 'profit or capital taken early whose cash row is missing, another amount, or on another cycle',
         count(*) FROM profit_draws d
   WHERE d.kind IN ('DRAW','CAPITAL')
     AND NOT EXISTS (SELECT 1 FROM financial_transactions f
                      WHERE f.id=d.ledger_entry_id
                        AND f.category=CASE d.kind WHEN 'DRAW' THEN 'profit_draw' ELSE 'capital_back_early' END
                        AND f.direction='OUTFLOW' AND f.amount=d.amount_egp
                        AND f.cycle_id=d.cycle_id AND f.related_id=d.id)
  UNION ALL SELECT 29.1, 'undone profit or capital taken early whose cash was not put back, or put back twice',
         count(*) FROM profit_draws d
   WHERE d.kind IN ('DRAW','CAPITAL') AND d.reversed_at IS NOT NULL
     AND (SELECT count(*) FROM financial_transactions f
           WHERE f.reversal_of_id=d.ledger_entry_id AND f.direction='INFLOW') <> 1
  UNION ALL SELECT 29.2, 'profit draw settled by a settlement that is not paid',
         count(*) FROM profit_draws d JOIN settlements s ON s.id=d.settled_by_id
   WHERE s.status <> 'PAID'
  UNION ALL SELECT 29.3, 'something owed carried from a settlement that is not paid',
         count(*) FROM profit_draws d JOIN settlements s ON s.id=d.carried_from_settlement_id
   WHERE d.kind='CARRIED' AND d.reversed_at IS NULL AND s.status <> 'PAID'
  UNION ALL SELECT 29.4, 'profit draw both undone and taken off a payout',
         count(*) FROM profit_draws WHERE reversed_at IS NOT NULL AND settled_by_id IS NOT NULL
  UNION ALL SELECT 29.5, 'capital taken back early above what he put in',
         count(*) FROM (
           SELECT d.cycle_id, d.partner_user_id, sum(d.amount_egp) AS taken
             FROM profit_draws d
            WHERE d.kind='CAPITAL' AND d.reversed_at IS NULL
            GROUP BY d.cycle_id, d.partner_user_id) t
         LEFT JOIN cycle_participants p ON p.cycle_id = t.cycle_id
              AND t.partner_user_id IN (p.partner_user_id, p.investor_user_id)
   WHERE p.id IS NULL OR t.taken > p.contribution_amount
  UNION ALL SELECT 29.6, 'cash taken back early with no capital row behind it',
         count(*) FROM financial_transactions f
   WHERE f.category='capital_back_early' AND f.reversal_of_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM profit_draws d
                      WHERE d.ledger_entry_id=f.id AND d.kind='CAPITAL')
  -- Running costs shared to cycles, 2026-11-08 to 2026-12-22 (BUSINESS_LOGIC
  -- §8). A part on a settled cycle stays with that settlement for good; one on a
  -- cycle not settled counts for nothing and is dropped by the next write, so
  -- the parts left may come to less than the cost, never more.
  UNION ALL SELECT 30, 'running cost whose parts on cycles come to more than it',
         count(*) FROM financial_transactions f
         JOIN (SELECT cost_entry_id, sum(amount_egp) AS total FROM running_cost_allocations GROUP BY cost_entry_id) a
           ON a.cost_entry_id = f.id
   WHERE a.total > f.amount
  UNION ALL SELECT 30.1, 'undone running cost still shared to a cycle',
         count(DISTINCT a.cost_entry_id) FROM running_cost_allocations a
   WHERE EXISTS (SELECT 1 FROM financial_transactions r WHERE r.reversal_of_id = a.cost_entry_id)
  UNION ALL SELECT 30.2, 'running cost shared to a cycle that does not take them, after its settlement was approved',
         count(*) FROM running_cost_allocations a
   WHERE EXISTS (SELECT 1 FROM settlements s WHERE s.cycle_id = a.cycle_id
                    AND s.status IN ('APPROVED','PAID') AND s.approved_at < a.created_at)
  -- The frozen cost lines of the settlement against the parts standing on its
  -- cycle: a part that came back onto a cycle whose settlement never took it
  -- would be charged to nobody, or twice.
  UNION ALL SELECT 30.3, 'settled cycle whose running-cost parts are not what its settlement took',
         count(*) FROM settlements s
   WHERE s.status IN ('APPROVED','PAID') AND jsonb_typeof(s.cost_breakdown->'costs') = 'array'
     AND coalesce((SELECT sum((l->>'amountEgp')::numeric)
                     FROM jsonb_array_elements(s.cost_breakdown->'costs') l WHERE l->>'kind' = 'shared'), 0)
      <> coalesce((SELECT sum(a.amount_egp) FROM running_cost_allocations a WHERE a.cycle_id = s.cycle_id), 0)
  -- Status history (BUSINESS_LOGIC §8, 2026-11-08): kept by a trigger.
  UNION ALL SELECT 31, 'cycle whose last recorded status is not its status',
         count(*) FROM import_cycles c
   WHERE c.status IS DISTINCT FROM (SELECT h.to_status FROM cycle_status_changes h
                                      WHERE h.cycle_id = c.id ORDER BY h.changed_at DESC, h.id DESC LIMIT 1)
  -- The public shop (BUSINESS_LOGIC §24, 2026-12-17). The database refuses a
  -- line that is not price × qty and a total that is not goods + fee; what it
  -- cannot see is the lines against the order, so both are summed here.
  UNION ALL SELECT 40, 'shop order whose lines do not add up to its goods, or goods + fee to its total',
         count(*) FROM shop_orders o
   WHERE o.subtotal <> (SELECT coalesce(sum(l.line_total), 0) FROM shop_order_lines l
                         WHERE l.shop_order_id = o.id)
      OR o.subtotal + o.delivery_fee <> o.total
  -- Payment received (InstaPay) or a call (COD) is what makes the sale; every
  -- status from there on stands on it.
  UNION ALL SELECT 40.1, 'shop order paid, confirmed, shipped or delivered with no sale',
         count(*) FROM shop_orders
   WHERE status IN ('PAID', 'CONFIRMED', 'SHIPPED', 'DELIVERED') AND sale_order_id IS NULL
  -- An order that ended without a sale gives its units back the moment it ends.
  UNION ALL SELECT 40.2, 'cancelled or expired shop order still holding stock',
         count(*) FROM shop_orders o
   WHERE o.status IN ('CANCELLED', 'EXPIRED')
     AND EXISTS (SELECT 1 FROM inventory_reservations r
                  WHERE r.shop_order_id = o.id AND r.status = 'ACTIVE')
  -- Payment received records the goods as an InstaPay payment on the sale;
  -- "paid" with nothing allocated is a sale that says paid and never was.
  UNION ALL SELECT 40.3, 'InstaPay shop order paid or later with no payment recorded',
         count(*) FROM shop_orders o
   WHERE o.payment_method = 'INSTAPAY' AND o.status IN ('PAID', 'SHIPPED', 'DELIVERED')
     AND NOT EXISTS (SELECT 1 FROM payment_allocations a JOIN payments p ON p.id = a.payment_id
                      WHERE a.sale_order_id = o.sale_order_id AND p.status = 'RECORDED')
  -- Return (2026-12-27). Returned means every unit is back or written off; part
  -- of an order back leaves it delivered.
  UNION ALL SELECT 40.31, 'returned shop order with units of its sale still out',
         count(*) FROM shop_orders o JOIN sale_orders s ON s.id = o.sale_order_id
   WHERE o.status = 'RETURNED' AND s.status NOT IN ('RETURNED', 'CANCELLED')
  -- The delivery fee is taken once and given back at most once, and only when
  -- the order was cancelled or something of it came back.
  UNION ALL SELECT 40.32, 'shop order whose delivery fee was taken twice, given back twice, or given back with nothing returned',
         count(*) FROM shop_orders o
         CROSS JOIN LATERAL (
           SELECT count(*) FILTER (WHERE f.direction = 'INFLOW') AS taken,
                  count(*) FILTER (WHERE f.direction = 'OUTFLOW') AS back,
                  coalesce(sum(f.amount) FILTER (WHERE f.direction = 'INFLOW'), 0) AS taken_egp,
                  coalesce(sum(f.amount) FILTER (WHERE f.direction = 'OUTFLOW'), 0) AS back_egp
             FROM financial_transactions f
            WHERE f.related_type = 'SHOP_ORDER' AND f.related_id = o.id AND f.category = 'delivery_fee') fee
   WHERE fee.taken > 1 OR fee.back > fee.taken OR fee.back_egp > fee.taken_egp
      OR (fee.back > 0 AND o.status <> 'CANCELLED'
          AND NOT EXISTS (SELECT 1 FROM sale_returns r WHERE r.sale_order_id = o.sale_order_id))
  -- The Return button sends back only money that came in.
  UNION ALL SELECT 40.33, 'shop order whose returns sent back more than its sale was paid',
         count(*) FROM shop_orders o
   WHERE (SELECT coalesce(sum(r.refund_egp), 0) FROM sale_returns r
           WHERE r.sale_order_id = o.sale_order_id AND r.refund_method = 'CASH'
             AND EXISTS (SELECT 1 FROM shop_order_events e WHERE e.sale_return_id = r.id))
       > (SELECT coalesce(sum(a.amount), 0) FROM payment_allocations a JOIN payments p ON p.id = a.payment_id
           WHERE a.sale_order_id = o.sale_order_id AND p.status = 'RECORDED')
  -- Delivered, cash received: the goods the buyer kept as a cash payment on the
  -- sale (what was sold less credit notes and price cuts, 2026-12-24), and the
  -- fee as other income beside it, once. Given back with a return (2026-12-27)
  -- it was still taken: 40.32 looks at what went back.
  UNION ALL SELECT 40.4, 'delivered cash-on-delivery shop order whose payments are not its goods, or fee income not its fee',
         count(*) FROM shop_orders o
   WHERE o.payment_method = 'COD' AND o.status = 'DELIVERED'
     AND (o.subtotal
          - (SELECT coalesce(sum(r.refund_egp), 0) FROM sale_returns r
              WHERE r.sale_order_id = o.sale_order_id AND r.refund_method = 'CREDIT_NOTE')
          - (SELECT coalesce(sum(c.amount_egp), 0) FROM sale_price_adjustments c
              WHERE c.sale_order_id = o.sale_order_id)
          <> (SELECT coalesce(sum(a.amount), 0) FROM payment_allocations a
                           JOIN payments p ON p.id = a.payment_id
                          WHERE a.sale_order_id = o.sale_order_id AND p.status = 'RECORDED')
          OR o.delivery_fee <> (SELECT coalesce(sum(f.amount), 0)
                                  FROM financial_transactions f
                                 WHERE f.related_type = 'SHOP_ORDER' AND f.related_id = o.id
                                   AND f.category = 'delivery_fee' AND f.direction = 'INFLOW'))
  -- Refused at the door: no payment, and the fee either taken whole or not at
  -- all (2026-12-26). Returned after it was delivered: kept, or given back whole.
  UNION ALL SELECT 40.5, 'cash-on-delivery shop order refused at the door with money on it other than its delivery fee',
         count(*) FROM shop_orders o
   WHERE o.payment_method = 'COD' AND o.status = 'RETURNED'
     AND (SELECT coalesce(sum(CASE WHEN f.direction = 'INFLOW' THEN f.amount ELSE -f.amount END), 0)
            FROM financial_transactions f
           WHERE f.related_type = 'SHOP_ORDER' AND f.related_id = o.id
             AND f.category = 'delivery_fee') NOT IN (0, o.delivery_fee)
SQL
)

# ── Images on disk ───────────────────────────────────────────────────
#
# The one check that cannot be a SQL query: file_assets rows point at files in
# apps/api/uploads, which is not in the database. Restoring a pg_dump on its own
# brings the rows back and leaves a catalogue of broken pictures — the exact
# failure that adding uploads to the backup in reset-db.sh is meant to prevent,
# and this is what notices when it has happened anyway.
UPLOADS="$ROOT/apps/api/uploads"
MISSING=0
while IFS= read -r key; do
  [ -z "$key" ] && continue
  [ -f "$UPLOADS/$key" ] || MISSING=$((MISSING + 1))
done < <(docker exec -i "$CONTAINER" psql -U postgres -d "$DB" -t -A -v ON_ERROR_STOP=1 <<'SQL'
SELECT object_key FROM file_assets;
SQL
)

# ── Payment proofs on disk ───────────────────────────────────────────
#
# A rider's InstaPay screenshot (§24) is a file beside the row, like an image:
# a restore that brings back the rows without uploads/ leaves the office a
# proof it cannot open. Counted here and added to the table as a check, so it
# reads, and fails the run, like the others.
MISSING_PROOFS=0
while IFS= read -r key; do
  [ -z "$key" ] && continue
  [ -f "$UPLOADS/$key" ] || MISSING_PROOFS=$((MISSING_PROOFS + 1))
done < <(docker exec -i "$CONTAINER" psql -U postgres -d "$DB" -t -A -v ON_ERROR_STOP=1 <<'SQL'
SELECT object_key FROM shop_payment_proofs;
SQL
)
CHECKS="$CHECKS
  UNION ALL SELECT 40.5, 'shop payment proof whose file is not on disk', ${MISSING_PROOFS}::bigint"

# Cash by the day it was paid (BUSINESS_LOGIC §9, 2026-12-28): each payment for
# goods or freight has its ledger row, for its own amount, on its own day.
CHECKS="$CHECKS
  UNION ALL SELECT 41, 'payment for goods or freight without its own cash row', count(*)
    FROM cost_payments p LEFT JOIN financial_transactions t ON t.id = p.ledger_transaction_id
    WHERE t.id IS NULL OR t.amount <> p.amount_egp OR t.occurred_on <> p.paid_on OR t.direction <> 'OUTFLOW'
      OR t.cycle_id IS DISTINCT FROM p.cycle_id
  UNION ALL SELECT 41.1, 'undone payment for goods or freight still counted as cash', count(*)
    FROM cost_payments p LEFT JOIN financial_transactions u ON u.id = p.undo_transaction_id
    WHERE (p.undone_at IS NULL) <> (p.undo_transaction_id IS NULL)
      OR (p.undone_at IS NOT NULL AND u.reversal_of_id IS DISTINCT FROM p.ledger_transaction_id)
  UNION ALL SELECT 41.2, 'payment for goods or freight dated in the future', count(*)
    FROM cost_payments WHERE paid_on > (now() AT TIME ZONE 'Africa/Cairo')::date
  UNION ALL SELECT 41.3, 'payment for goods or freight whose pounds are not its amount at its rate', count(*)
    FROM cost_payments WHERE amount_egp <> round(amount * rate_to_egp, 2)
  UNION ALL SELECT 41.4, 'purchase order paid more than it costs', count(*) FROM (
    SELECT o.id FROM purchase_orders o JOIN cost_payments p ON p.purchase_order_id = o.id AND p.undone_at IS NULL
    GROUP BY o.id HAVING sum(p.amount) > round((SELECT coalesce(sum(i.line_total), 0) FROM purchase_order_items i WHERE i.purchase_order_id = o.id), 2)) x
  UNION ALL SELECT 41.5, 'shipping leg paid more than it costs', count(*) FROM (
    SELECT l.id FROM shipping_legs l JOIN cost_payments p ON p.leg_id = l.id AND p.undone_at IS NULL
    GROUP BY l.id, l.amount HAVING sum(p.amount) > round(l.amount, 2)) x
  UNION ALL SELECT 41.6, 'cash row of a payment that does not exist', count(*)
    FROM financial_transactions t
    WHERE (t.related_type = 'COST_PAYMENT' AND NOT EXISTS (SELECT 1 FROM cost_payments p WHERE p.id = t.related_id))
  UNION ALL SELECT 41.65, 'missing goods decided without saying what happened, or paid for without a loss', count(*)
    FROM missing_goods m
    WHERE (m.closed_at IS NULL) <> (m.outcome IS NULL)
      OR (m.outcome = 'ARRIVED' AND m.loss_id IS NOT NULL)
      OR (m.outcome IN ('PAID', 'LOST') AND m.loss_id IS NULL)
      OR EXISTS (SELECT 1 FROM shipment_losses x WHERE x.id = m.loss_id
        AND (x.qty <> m.qty OR x.leg_id <> m.leg_id OR x.purchase_order_item_id <> m.purchase_order_item_id))
  UNION ALL SELECT 41.66, 'a repeating bill paid by an expense that was reversed or is not one', count(*)
    FROM recurring_bill_payments b
    JOIN financial_transactions t ON t.id = b.ledger_transaction_id
    WHERE b.undone_at IS NULL
      AND (t.direction <> 'OUTFLOW' OR t.reversal_of_id IS NOT NULL
        OR EXISTS (SELECT 1 FROM financial_transactions u WHERE u.reversal_of_id = t.id))
  UNION ALL SELECT 41.7, 'handover freight the business paid without its cash row', count(*)
    FROM handover_freight_payments p
    WHERE NOT EXISTS (SELECT 1 FROM lender_financings f WHERE f.freight_payment_id = p.id AND f.removed_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM financial_transactions t
        WHERE t.related_type = 'HANDOVER_FREIGHT_PAYMENT' AND t.related_id = p.id AND t.reversal_of_id IS NULL
          AND t.amount = p.amount_egp AND t.occurred_on = p.paid_on
          AND NOT EXISTS (SELECT 1 FROM financial_transactions u WHERE u.reversal_of_id = t.id))
  UNION ALL SELECT 41.8, 'freight paid from accounts whose parts are not its pounds, or that somebody is also owed for', count(*) FROM (
    SELECT p.id FROM handover_freight_payments p
    JOIN partner_account_movements m ON m.freight_payment_id = p.id AND m.reversed_at IS NULL
    GROUP BY p.id, p.amount_egp, p.paid_by_user_id
    HAVING sum(m.amount_egp) <> p.amount_egp OR p.paid_by_user_id IS NOT NULL OR bool_or(m.kind <> 'CONTRIBUTION')
      OR bool_or(m.occurred_on <> p.paid_on)) x
  UNION ALL SELECT 41.85, 'account money undone but still naming a freight payment', count(*)
    FROM partner_account_movements WHERE reversed_at IS NOT NULL AND freight_payment_id IS NOT NULL"

docker exec -i "$CONTAINER" psql -U postgres -d "$DB" -v ON_ERROR_STOP=1 <<SQL
\pset border 2
SELECT check_name, count FROM ($CHECKS) checks ORDER BY ord;
SQL

FAILING=$(docker exec -i "$CONTAINER" psql -U postgres -d "$DB" -t -A -v ON_ERROR_STOP=1 <<SQL
SELECT coalesce(sum(count), 0) FROM ($CHECKS) checks;
SQL
)

if [ "$MISSING" -gt 0 ]; then
  echo
  echo "$MISSING image(s) recorded in the database are not on disk."
  echo "  Restore the matching .backups/*-uploads.tar.gz into apps/api/."
fi

if [ "${FAILING:-0}" -gt 0 ] || [ "$MISSING" -gt 0 ]; then
  echo
  # A count, not a record count: one bad row can break more than one rule.
  echo "$FAILING check(s) found records the business could not have produced."
  exit 1
fi
exit 0
