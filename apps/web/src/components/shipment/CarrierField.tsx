'use client';

import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useNumberFormat } from '@/lib/numbers';
import { Plus } from '@/components/ui/icons';
import { AnswerCards } from '@/components/ui/popup-parts';
import { FieldWithQuickCreate } from '@/components/ui/quick-create';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

export interface Provider {
  id: string;
  name: string;
  contactPerson?: string | null;
  _count?: { shippingLegs?: number };
}

export function useProviders() {
  const { data, isPending } = useQuery({
    queryKey: ['providers'],
    queryFn: () => api.get('/providers').then((r) => r.data.data ?? r.data),
  });
  const list: Provider[] = Array.isArray(data) ? data : [];

  /**
   * A chosen provider, as both the link and the label. The leg keeps the name
   * too: it is what the tables render, and it survives the provider record
   * being renamed or removed. `name:<x>` is a leg's own unlinked provider
   * offered back to it, so it carries no id.
   */
  const fields = (id: FormDataEntryValue | null) => {
    const value = String(id ?? '');
    if (value.startsWith('name:')) return { providerId: undefined, provider: value.slice(5) };
    const found = list.find((p) => p.id === value);
    return { providerId: found?.id, provider: found?.name };
  };

  /** The providers to choose from, plus whatever an older leg already says. */
  const options = (current?: string | null) => {
    const out = list.map((p) => ({ value: p.id, label: p.name, hint: p.contactPerson ?? undefined }));
    if (current && !list.some((p) => p.name === current)) {
      out.unshift({ value: `name:${current}`, label: current, hint: undefined });
    }
    return out;
  };
  return { list, loading: isPending, fields, options };
}

const legsOf = (p: Provider) => Number(p._count?.shippingLegs) || 0;

/** The providers that carried the most legs, most first; one that never carried any is not among them. */
export function mostUsed(list: Provider[], howMany: number): Provider[] {
  return list
    .filter((p) => legsOf(p) > 0)
    .sort((a, b) => legsOf(b) - legsOf(a) || a.name.localeCompare(b.name))
    .slice(0, howMany);
}

const ELSE = 'else';

/**
 * "Who carries it?" (owner 2026-12-24): the two providers used most as cards —
 * on an existing leg, its own first — and "Someone else", which opens the whole
 * list with its quick-create `+`. While nobody has carried a leg yet there is
 * nothing to put on a card, so the list is there at once.
 *
 * The answer is posted as `providerId`, a provider's id or `name:<x>` (see
 * `fields`), whichever way it was given.
 */
export function CarrierField({
  providers,
  leg,
  required,
}: {
  providers: ReturnType<typeof useProviders>;
  /** The leg being edited, which has its own provider already. */
  leg?: { providerId?: string | null; provider?: string | null };
  required?: boolean;
}) {
  const t = useTranslations('shipments');
  const tph = useTranslations('placeholders');
  const { formatNumber } = useNumberFormat();
  const pickerId = useId();
  const { list, loading } = providers;

  const own =
    leg?.providerId || list.find((p) => p.name === leg?.provider)?.id || (leg?.provider ? `name:${leg.provider}` : '');
  const [chosen, setChosen] = useState<string | null>(null);
  const [someoneElse, setSomeoneElse] = useState(false);

  // The cards are settled once, when the list first arrives: a provider added
  // here refreshes the list, and a card must not move or go from under a tap.
  const [cards, setCards] = useState<{ value: string; label: string; legs: number }[] | null>(null);
  if (cards === null && !loading) {
    const mine = list.find((p) => p.id === own);
    const card = (p: Provider) => ({ value: p.id, label: p.name, legs: legsOf(p) });
    const first = mine ? [card(mine)] : own ? [{ value: own, label: leg?.provider || '—', legs: 0 }] : [];
    setCards([...first, ...mostUsed(list.filter((p) => p.id !== own), 2 - first.length).map(card)]);
  }

  if (cards === null) {
    return (
      <div aria-busy="true">
        <p className="mb-2 text-sm font-medium text-foreground">{t('whoCarries')}</p>
        <div className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  const value = chosen ?? own;
  const listOpen = someoneElse || cards.length === 0;

  const picker = (
    <FieldWithQuickCreate entity="provider" onCreated={(made) => setChosen(made.id)}>
      <Select
        kind="provider"
        id={pickerId}
        name="providerId"
        required={required || someoneElse}
        value={value}
        onChange={setChosen}
        placeholder={tph('chooseProvider')}
        searchPlaceholder={tph('searchProviders')}
        options={providers.options(leg?.provider)}
      />
    </FieldWithQuickCreate>
  );

  if (cards.length === 0) {
    return (
      <div>
        <label htmlFor={pickerId} className="mb-1 block text-sm font-medium text-foreground">
          {t('whoCarries')}
        </label>
        {picker}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <AnswerCards
        three={cards.length === 2}
        name="carrier"
        legend={t('whoCarries')}
        required={required}
        value={listOpen ? ELSE : value}
        onChange={(v) => {
          setSomeoneElse(v === ELSE);
          // Someone else is not whoever was picked before them.
          setChosen(v === ELSE ? '' : v);
        }}
        options={[
          ...cards.map((c) => ({
            value: c.value,
            label: c.label,
            description: c.legs > 0 ? t('carrierLegs', { count: c.legs, n: formatNumber(c.legs) }) : undefined,
          })),
          { value: ELSE, label: t('someoneElse'), icon: Plus },
        ]}
      />
      {listOpen ? (
        <div>
          <label htmlFor={pickerId} className="sr-only">
            {t('provider')}
          </label>
          {picker}
        </div>
      ) : (
        <input type="hidden" name="providerId" value={value} />
      )}
    </div>
  );
}
