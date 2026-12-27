import type { AccountFunding, EqualShares } from './funding-card';
import type { TakeMoneyView, TakePerson } from './take-money-card';

/**
 * One person on the cycle's Money tab: what the funding says about them and
 * what they can take, side by side. The two answers come from two endpoints
 * and name people differently — by user, by participant row, or both.
 */
export interface MoneyPerson {
  key: string;
  name: string;
  /** Null for someone not on the cycle who paid for it. */
  participantType: string | null;
  userId: string | null;
  participantId: string | null;
  putIn?: AccountFunding['putIn']['byPartner'][number];
  partner?: AccountFunding['partners'][number];
  participant?: AccountFunding['participants'][number];
  equal?: EqualShares['lines'][number];
  take?: TakePerson;
}

const INVESTOR = 'TEMP_INVESTOR';

/**
 * Everyone either answer names, once each, in the server's order: the
 * partners, then the investors, then anyone else who paid. Either answer may
 * be missing (still loading, or failed): the cards show what is known.
 *
 * An investor's putting-in is listed by user and their row by participant.
 * What can be taken carries both ids and joins them; without it, the name
 * does, among investors only.
 */
export function moneyPeople(funding: AccountFunding | undefined, take: TakeMoneyView | undefined): MoneyPerson[] {
  const people: MoneyPerson[] = [];
  const userOf = new Map<string, string>();
  for (const p of funding?.partners ?? []) userOf.set(p.participantId, p.partnerUserId);
  for (const p of take?.people ?? []) if (p.participantId) userOf.set(p.participantId, p.userId);

  for (const row of funding?.putIn.byPartner ?? []) {
    people.push({
      key: row.partnerUserId,
      name: row.name,
      participantType: row.participantType ?? null,
      userId: row.partnerUserId,
      participantId: null,
      putIn: row,
    });
  }

  for (const row of funding?.participants ?? []) {
    const userId = userOf.get(row.participantId) ?? null;
    let person = userId ? people.find((p) => p.userId === userId) : undefined;
    if (!person && !userId && row.participantType === INVESTOR) {
      person = people.find((p) => p.participantType === INVESTOR && !p.participantId && p.name === row.name);
    }
    if (!person) {
      person = { key: userId ?? row.participantId, name: row.name, participantType: row.participantType, userId, participantId: null };
      people.push(person);
    }
    person.participantId = row.participantId;
    person.participantType = row.participantType;
    person.participant = row;
    person.partner = funding!.partners.find((p) => p.participantId === row.participantId);
    person.equal = funding!.equalShares?.lines.find((l) => l.participantId === row.participantId);
  }

  for (const row of take?.people ?? []) {
    let person = people.find((p) => p.userId === row.userId || (!!row.participantId && p.participantId === row.participantId));
    if (!person) {
      person = { key: row.userId, name: row.name, participantType: row.participantType, userId: row.userId, participantId: row.participantId ?? null };
      people.push(person);
    }
    person.take = row;
  }
  return people;
}
