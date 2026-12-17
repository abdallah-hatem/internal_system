import { notFound } from 'next/navigation';

/** Any path the shop does not have: the localised 404, inside the shop's layout. */
export default function CatchAll() {
  notFound();
}
