import { createHmac, timingSafeEqual } from 'node:crypto';
import { revalidatePath } from 'next/cache';

/** How far the office's clock and ours may differ, and how long a message is good for (seconds). */
const GOOD_FOR = 60;

function fromTheOffice(proof: string | null): boolean {
  const secret = process.env.SHOP_TICKET_SECRET;
  const [at, given] = (proof ?? '').split('.');
  if (!secret || secret.length < 32 || !given || !(Math.abs(Date.now() / 1000 - Number(at)) <= GOOD_FOR)) return false;
  const right = Buffer.from(createHmac('sha256', secret).update(`refresh|${at}`).digest('hex'));
  const theirs = Buffer.from(given);
  return right.length === theirs.length && timingSafeEqual(right, theirs);
}

/**
 * Something was saved in the office: every page kept ready, and every answer kept from the API, is made again at its next
 * opening (§24, owner 2026-12-31: "I just updated … the offer prices but nothing in store changed"). The API sends it
 * (`store-refresh.interceptor.ts`). When a message is lost the pages still come right by themselves after their time.
 */
export async function POST(req: Request) {
  if (!fromTheOffice(req.headers.get('x-sf-refresh'))) return new Response(null, { status: 403 });
  revalidatePath('/', 'layout');
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}
