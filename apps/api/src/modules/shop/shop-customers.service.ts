import { Injectable } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Prisma.sql builds the query; the client is PrismaService
import { Prisma } from '@prisma/client';

import { notFound } from '../../common/api-error';
import {
  filterOf,
  pageOf,
  searchOf,
  sortOf,
  type ListQuery,
} from '../../common/list-query';
import { isUuid } from '../../common/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import {
  SHOP_CUSTOMER_KINDS,
  SHOP_CUSTOMER_ORDERS,
  type ShopCustomer,
  type ShopCustomerDetail,
  type ShopCustomerKind,
  type ShopOrderStatus,
} from '../../shared-contract/shop';
import { returnedAs } from './shop-came-back';
import { ShopOrdersService } from './shop-orders.service';
import { ENDED_SELECT } from './shop-phone-past';
import { IS_A_SALE } from './shop-sales';

const SIGN_IN_ID = /^[a-f0-9]{64}$/;

/** How each of these orders was placed. An order not in the answer is a guest's. */
export async function buyerKinds(
  db: Pick<Prisma.TransactionClient, 'shopOrderOwner' | 'shopShopper'>,
  orderIds: string[],
): Promise<Map<string, ShopCustomerKind>> {
  if (orderIds.length === 0) return new Map();
  const owners = await db.shopOrderOwner.findMany({
    where: { orderId: { in: orderIds } },
  });
  if (owners.length === 0) return new Map();
  const known = await db.shopShopper.findMany({
    where: { id: { in: owners.map((o) => o.shopper) } },
    select: { id: true, signIn: true },
  });
  const signIn = new Map(known.map((s) => [s.id, s.signIn]));
  return new Map(
    owners.map((o) => [o.orderId, signIn.get(o.shopper) ?? 'ACCOUNT']),
  );
}

/**
 * Everyone of the store, one row a person (§24, 2026-12-31).
 *
 * Who someone is: the sign-in they ordered with; for an order without one, the sign-in that last ordered with the same phone
 * (GUESS: the same phone is the same person); else the phone itself. Two sign-ins stay two people, even with one phone:
 * Google and Apple do not say they are the same. This is the office's view only: a buyer never sees a guest order in
 * their account because the phone matches.
 *
 * `kept` is only what was paid for: InstaPay from the start, cash once it is delivered. It is what the sale is worth now, `orderValueNow` said in SQL; the database test holds the two together.
 */
const PEOPLE = Prisma.sql`
  phone_owner AS (
    SELECT DISTINCT ON (o.buyer_phone) o.buyer_phone AS phone, w.shopper
      FROM shop_orders o JOIN shop_order_owners w ON w.order_id = o.id
     ORDER BY o.buyer_phone, o.created_at DESC, o.id DESC
  ), placed AS (
    SELECT o.id, o.created_at, o.customer_id,
           COALESCE(w.shopper, p.shopper, o.buyer_phone) AS person,
           COALESCE(w.shopper, p.shopper) IS NOT NULL AS signed,
           w.shopper IS NULL AS as_guest,
           CASE WHEN ${IS_A_SALE} AND (o.payment_method = 'INSTAPAY' OR o.status = 'DELIVERED') THEN s.total
             - COALESCE((SELECT SUM(r.refund_egp) FROM sale_items i
                 JOIN sale_return_items r ON r.sale_item_id = i.id WHERE i.sale_order_id = s.id), 0)
             - COALESCE((SELECT SUM(a.amount_egp) FROM sale_price_adjustments a WHERE a.sale_order_id = s.id), 0)
           ELSE 0 END AS kept
      FROM shop_orders o
      LEFT JOIN shop_order_owners w ON w.order_id = o.id
      LEFT JOIN phone_owner p ON p.phone = o.buyer_phone
      LEFT JOIN sale_orders s ON s.id = o.sale_order_id
  ), bought AS (
    SELECT person, BOOL_OR(signed) AS signed, BOOL_OR(as_guest) AS guest, COUNT(*)::int AS orders,
           SUM(kept) AS spent, MIN(created_at) AS first_at, MAX(created_at) AS last_at,
           (ARRAY_AGG(id ORDER BY created_at DESC, id DESC))[1] AS last_id,
           (ARRAY_AGG(customer_id ORDER BY created_at DESC, id DESC) FILTER (WHERE customer_id IS NOT NULL))[1] AS customer_id
      FROM placed GROUP BY person
  ), people AS (
    SELECT COALESCE(b.person, a.id) AS person,
           COALESCE(a.id, CASE WHEN b.signed THEN b.person ELSE b.last_id::text END) AS id,
           COALESCE(a.sign_in::text, CASE WHEN b.signed THEN 'ACCOUNT' ELSE 'GUEST' END) AS kind,
           COALESCE(b.signed AND b.guest, FALSE) AS "alsoGuest",
           COALESCE(l.buyer_name, a.name) AS name, a.email AS "signInEmail", l.buyer_email AS "orderEmail",
           l.buyer_phone AS phone, COALESCE(b.orders, 0) AS orders, COALESCE(b.spent, 0) AS spent,
           b.last_at AS "lastOrderAt", LEAST(a.first_seen_at, b.first_at) AS "firstAt",
           GREATEST(a.last_seen_at, b.last_at) AS "lastAt",
           b.customer_id AS "customerId", l.governorate, l.city, l.address_line AS line, l.address_notes AS notes
      FROM bought b
      FULL JOIN shop_shoppers a ON a.id = b.person
      LEFT JOIN shop_orders l ON l.id = b.last_id
  )`;

interface Person {
  person: string;
  id: string;
  kind: ShopCustomerKind;
  alsoGuest: boolean;
  name: string | null;
  signInEmail: string | null;
  orderEmail: string | null;
  phone: string | null;
  orders: number;
  spent: Prisma.Decimal;
  lastOrderAt: Date | null;
  firstAt: Date;
  lastAt: Date;
  customerId: string | null;
  governorate: string | null;
  city: string | null;
  line: string | null;
  notes: string | null;
}

const shown = (p: Person): ShopCustomer => ({
  id: p.id,
  kind: p.kind,
  alsoGuest: p.alsoGuest,
  name: p.name,
  signInEmail: p.signInEmail,
  orderEmail: p.orderEmail,
  phone: p.phone,
  orders: p.orders,
  spentEgp: new Prisma.Decimal(p.spent).toFixed(2),
  lastOrderAt: p.lastOrderAt?.toISOString() ?? null,
  firstAt: p.firstAt.toISOString(),
  lastAt: p.lastAt.toISOString(),
});

/** The person last, so two pages never share one. */
const SORTS = {
  recent: Prisma.sql`"lastAt" DESC, person`,
  spent: Prisma.sql`spent DESC, "lastAt" DESC, person`,
  orders: Prisma.sql`orders DESC, "lastAt" DESC, person`,
  name: Prisma.sql`LOWER(name) ASC NULLS LAST, person`,
};

/** A phone as it is stored, whichever way it was typed: 01XXXXXXXXX, or the end or start of one. */
const phoneTyped = (term: string) =>
  /^[\d\s()+-]+$/.test(term)
    ? term.replace(/\D/g, '').replace(/^(00)?20(?=1)/, '0')
    : '';

/** Store customers (BUSINESS_LOGIC §24, owner 2026-12-31). Read only: nothing here changes a person or an order. */
@Injectable()
export class ShopCustomersService {
  constructor(
    private prisma: PrismaService,
    private orders: ShopOrdersService,
  ) {}

  async list(query: ListQuery & { kind?: unknown; ordered?: unknown }) {
    const { page, pageSize, skip, take } =
      pageOf(query) ?? pageOf({ page: 1 })!;
    const { orderBy } = sortOf(query, SORTS);
    const kind = filterOf(query.kind, 'kind', SHOP_CUSTOMER_KINDS);
    const ordered = filterOf(query.ordered, 'ordered', ['yes', 'no'] as const);
    const term = searchOf(query);

    const where: Prisma.Sql[] = [Prisma.sql`TRUE`];
    if (ordered === 'yes') where.push(Prisma.sql`orders > 0`);
    if (ordered === 'no') where.push(Prisma.sql`orders = 0`);
    if (term) {
      const text = term.toLowerCase();
      const phone = phoneTyped(term);
      // STRPOS, so a % or _ typed is only itself. Any order of theirs may hold the name, phone or number looked for.
      where.push(Prisma.sql`(
        STRPOS(LOWER(CONCAT_WS(' ', name, "signInEmail", "orderEmail")), ${text}) > 0
        OR person IN (
          SELECT p.person FROM placed p JOIN shop_orders o ON o.id = p.id
           WHERE STRPOS(LOWER(CONCAT_WS(' ', o.number, o.buyer_name, o.buyer_email)), ${text}) > 0
              OR (${phone} <> '' AND STRPOS(o.buyer_phone, ${phone}) > 0)))`);
    }
    const match = Prisma.join(where, ' AND ');
    const ofKind = kind ? Prisma.sql`kind = ${kind}` : Prisma.sql`TRUE`;
    // The cards choose the kind, so they count what the search and the other filter leave.
    const [groups, rows] = await Promise.all([
      this.prisma.$queryRaw<{ kind: ShopCustomerKind; n: number }[]>`
        WITH ${PEOPLE} SELECT kind, COUNT(*)::int AS n FROM people WHERE ${match} GROUP BY kind`,
      this.prisma.$queryRaw<Person[]>`
        WITH ${PEOPLE} SELECT * FROM people WHERE ${match} AND ${ofKind}
        ORDER BY ${orderBy} LIMIT ${take} OFFSET ${skip}`,
    ]);
    const n = (k: ShopCustomerKind) => groups.find((g) => g.kind === k)?.n ?? 0;
    const all = groups.reduce((sum, g) => sum + g.n, 0);
    const total = kind ? n(kind) : all;
    return {
      data: rows.map(shown),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
        counts: {
          all,
          google: n('GOOGLE'),
          apple: n('APPLE'),
          guest: n('GUEST'),
        },
      },
    };
  }

  /** By a sign-in's id, or by any order of theirs: a guest has no id of their own, and an order's page leads here. */
  async detail(id: string): Promise<ShopCustomerDetail> {
    if (!SIGN_IN_ID.test(id) && !isUuid(id)) throw notFound('shopCustomer');
    await this.orders.expireLapsed();
    const who = SIGN_IN_ID.test(id)
      ? Prisma.sql`person = ${id}`
      : Prisma.sql`person = (SELECT person FROM placed WHERE id = ${id}::uuid)`;
    const [[person], history] = await Promise.all([
      this.prisma.$queryRaw<Person[]>`
        WITH ${PEOPLE} SELECT * FROM people WHERE ${who}`,
      this.prisma.$queryRaw<
        {
          id: string;
          number: string;
          at: Date;
          status: ShopOrderStatus;
          total: Prisma.Decimal;
          asGuest: boolean;
        }[]
      >`
        WITH ${PEOPLE}
        SELECT o.id, o.number, o.created_at AS at, o.status::text AS status, o.total, p.as_guest AS "asGuest"
          FROM placed p JOIN shop_orders o ON o.id = p.id
         WHERE ${who}
         ORDER BY o.created_at DESC, o.id DESC LIMIT ${SHOP_CUSTOMER_ORDERS}`,
    ]);
    if (!person) throw notFound('shopCustomer');
    const returned = await this.prisma.shopOrder.findMany({
      where: {
        id: {
          in: history.filter((o) => o.status === 'RETURNED').map((o) => o.id),
        },
      },
      select: ENDED_SELECT,
    });
    const ended = new Map(returned.map((o) => [o.id, returnedAs(o)]));
    return {
      ...shown(person),
      address:
        person.governorate !== null && person.city !== null
          ? {
              governorate: person.governorate,
              city: person.city,
              line: person.line ?? '',
              notes: person.notes,
            }
          : null,
      customerId: person.customerId,
      history: history.map((o) => ({
        id: o.id,
        number: o.number,
        at: o.at.toISOString(),
        status: o.status,
        returnedAs: ended.get(o.id) ?? null,
        totalEgp: new Prisma.Decimal(o.total).toFixed(2),
        asGuest: o.asGuest,
      })),
    };
  }
}
