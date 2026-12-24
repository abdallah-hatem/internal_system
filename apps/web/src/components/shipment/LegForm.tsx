'use client';

import { useId, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle } from '@/components/ui/icons';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { useCodeLabel } from '@/lib/labels';
import { useToast } from '@/components/ui/toast';
import { Select } from '@/components/ui/select';
import { FieldMark, InputField, useTextDirection } from '@/components/ui/fields';
import { FooterTotal } from '@/components/ui/form-parts';
import { AnswerCards } from '@/components/ui/popup-parts';
import { ValidatedForm } from '@/components/ui/validated-form';
import { Dialog, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { nextLegToAdd } from '@/components/cycles/leg-plan';
import {
  ShippingCostFields,
  readShippingCostFields,
  type LegCostNow,
  type ShippingCostDefaults,
} from '@/components/shipping/ShippingCostFields';
import { Link } from '@/i18n/navigation';
import { CarrierField, useProviders } from './CarrierField';
import { LegRoute } from './LegRoute';
import { refreshAfterShipmentWrite } from './ShipmentDialog';
import { useAnnounceStatusMove } from './status-move';
import { LegDepartureFields, useLegDeparture } from './LegDepartureFields';
import { useShipment } from './ShipmentPanel';
import type { Shipment } from './shipment-model';

/**
 * A shipping leg's create and edit forms — defined once (CLAUDE.md §13) and
 * rendered by the Shipments page and by the cycle page's Shipment panel ("Add
 * next leg", "Edit leg"). Each asks a few questions answered by tapping (owner
 * 2026-12-24): which way, who carries it, how it is charged, has it left; the
 * footer keeps what it comes to. Each form owns its request, its refusals and
 * what it refreshes, so the two places cannot drift.
 */

/** A leg as `GET /shipping/legs` and `GET /cycles/:id` return it. */
export interface LegRow {
  id: string;
  cycleId: string;
  cycle?: { code: string };
  sequence: number;
  origin: string;
  destination: string;
  provider?: string | null;
  /** Null on every leg made before the pickers carried the id. */
  providerId?: string | null;
  trackingRef?: string | null;
  status: string;
  departedOn?: string | null;
  arrivedOn?: string | null;
  amount?: number | string | null;
  costBasis?: 'PER_PIECE' | 'PER_WEIGHT' | 'FLAT';
  ratePerUnit?: number | string | null;
  chargeablePieces?: number | string | null;
  chargeableWeightKg?: number | string | null;
  currency?: string;
  fxRateToEgp?: number | string | null;
  amountEgp?: number | string | null;
}

/**
 * Whether a leg's cost can be changed now, as the server says it on the
 * cycle's shipment (§2, 2026-10-17): its own check, so the form offers the
 * fields exactly when a save would be accepted, names the refusal's reason by
 * its code when not, and warns when a change re-prices units already received.
 * While the shipment is loading nothing is locked; a save then is the server's
 * to refuse.
 */
export function legCostState(
  shipment: Pick<Shipment, 'costEditable' | 'costLockedReason' | 'costLockedParams' | 'costChangeRecosts'> | undefined,
): { locked: boolean; reason: string | null; params: Record<string, string>; recosts: boolean } {
  const locked = shipment?.costEditable === false;
  return {
    locked,
    reason: locked ? (shipment.costLockedReason ?? null) : null,
    params: (locked && shipment.costLockedParams) || {},
    recosts: !locked && shipment?.costChangeRecosts === true,
  };
}

/**
 * What the leg comes to, in the footer: in its own currency, then in pounds and
 * for each piece. A piece's share is the costing's own (§2): the leg's cost over
 * everything the cycle ordered. A leg charged by weight is shared by weight, so
 * there it is an average and says so. A dash until the cost is all typed.
 */
function LegCostTotal({ cost, ordered }: { cost: LegCostNow | null; ordered: number }) {
  const t = useTranslations('shippingCost');
  const { formatMoney, formatAmount } = useNumberFormat();
  const known = cost?.entered ? cost : null;
  const foreign = !!known && known.currency !== 'EGP';
  const each = known && known.egp !== null && ordered > 0 ? known.egp / ordered : null;
  const hints = known
    ? [
        foreign && (known.egp === null ? t('noRateYet') : formatMoney(known.egp)),
        each !== null &&
          t(known.costBasis === 'PER_WEIGHT' ? 'aPieceOnAverage' : 'aPiece', {
            amount: foreign ? formatAmount(each) : formatMoney(each),
          }),
      ].filter((h): h is string => !!h)
    : [t('legTotal')];
  return (
    <FooterTotal
      testId="leg-cost-preview"
      value={<bdi dir="ltr">{known ? formatMoney(known.native, known.currency) : '—'}</bdi>}
      hint={
        hints.length > 0 && (
          <span className="flex flex-wrap gap-x-1.5">
            {hints.map((hint, i) => (
              <span key={i} className="flex gap-x-1.5">
                {i > 0 && <span aria-hidden="true">·</span>}
                <bdi>{hint}</bdi>
              </span>
            ))}
          </span>
        )
      }
    />
  );
}

const inputClass =
  'w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:ring-2 focus:ring-ring focus:outline-none';

/** A place typed by hand, kept while the other answer is looked at. */
function PlaceField({
  label,
  name,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  name: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const text = useTextDirection(value);
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-foreground">
        {label}
        <FieldMark required />
      </label>
      <input
        id={id}
        name={name}
        required
        value={value}
        dir={text.dir}
        onInput={text.onInput}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={inputClass}
      />
    </div>
  );
}

/** "Guangzhou, CN" as a card says it: the city. */
const city = (place: string) => place.split(',')[0].trim() || place;

/**
 * "Guangzhou → Dubai" as plain text, for a card's name. The arrow points at the
 * destination in both directions, and each place keeps its own order (`LegRoute`
 * is the same thing where markup is allowed).
 */
function useRouteText() {
  const rtl = useLocale() === 'ar';
  return (origin: string, destination: string) =>
    rtl
      ? `\u2068${city(origin)}\u2069 ← \u2068${city(destination)}\u2069`
      : `${city(origin)} → ${city(destination)}`;
}

/** Why the cost is fixed — the refusal's own sentence, by its code (rule 9) — and where a late charge goes. */
function CostLockedNote({ reason, params }: { reason: string | null; params: Record<string, string> }) {
  const t = useTranslations('shipments');
  const apiError = useApiError();
  const said = reason ? apiError({ response: { data: { error: { code: reason, params } } } }, t('costLocked')) : t('costLocked');
  return (
    <p data-testid="leg-cost-locked" data-reason={reason ?? undefined} className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground">
      {said}{' '}
      <Link href="/ledger" className="cursor-pointer font-medium text-primary hover:underline">
        {t('costLockedLedger')}
      </Link>
    </p>
  );
}

/**
 * Add a leg. On a cycle's page it is that cycle's (`fixedCycleId`) and the
 * route's next leg is the first answer (`defaults`); on the Shipments page the
 * cycle is picked, and once it is, the same route answers from what the cycle
 * already has recorded. With no next leg to offer — no cycle yet, or every leg
 * of its route recorded — the places are typed.
 */
export function LegCreateForm({
  title,
  testId,
  cycles,
  fixedCycleId,
  defaults,
  costStart,
  handovers = false,
  onDone,
}: {
  /** The dialog's title; the form renders in the shared dialog (§13: it portals out of any form). */
  title: string;
  /** `data-leg-form` on the dialog, for tests. */
  testId?: string;
  /**
   * A leg leaving the UAE added from the cycle page (§1, owner 2026-11-20): it
   * goes in handovers, so no departure and no cost are asked — its freight is
   * its handovers'.
   */
  handovers?: boolean;
  /** The cycles to pick from — the Shipments page. */
  cycles?: { id: string; code: string; originType?: string; status?: string }[];
  /** The cycle this leg is for — the cycle page. */
  fixedCycleId?: string;
  defaults?: { sequence: number; origin: string; destination: string };
  /** The cost fields' starting currency and basis — the cycle page passes the route's (leg-plan.ts `legCostStart`). */
  costStart?: ShippingCostDefaults;
  onDone: () => void;
}) {
  const t = useTranslations('shipments');
  const tShipment = useTranslations('shipment');
  const tHandovers = useTranslations('handovers');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');
  const codeLabel = useCodeLabel();
  const apiError = useApiError();
  const { addToast } = useToast();
  const announce = useAnnounceStatusMove();
  const queryClient = useQueryClient();
  const providers = useProviders();

  const [cycleId, setCycleId] = useState(fixedCycleId ?? '');
  const departure = useLegDeparture(cycleId);
  const { shipment } = departure;
  const [cost, setCost] = useState<LegCostNow | null>(null);

  // The next leg of the chosen cycle's route, from the legs it has.
  const picked = cycles?.find((c) => c.id === cycleId);
  const suggested =
    defaults ??
    (picked && shipment ? nextLegToAdd(picked.originType, (shipment.legs ?? []).map((l) => l.sequence)) : null);
  const [way, setWay] = useState<'next' | 'other' | null>(null);
  const [places, setPlaces] = useState({ origin: '', destination: '' });
  // Null until typed: it follows the cycle's next leg.
  const [typedSequence, setSequence] = useState<string | null>(null);
  // A place typed before the cycle was picked is an answer already given.
  const typedPlace = places.origin !== '' || places.destination !== '';
  const onRoute = !!suggested && (way === null ? !typedPlace : way === 'next');
  const sequence = onRoute ? String(suggested.sequence) : (typedSequence ?? (suggested ? String(suggested.sequence) : ''));
  const routeText = useRouteText();
  const code = shipment?.code ?? picked?.code;

  // Set before the request: `isPending` only disables the button after a render.
  const saving = useRef(false);
  const formId = useId();
  const create = useMutation({
    mutationFn: ({ cycleId: id, ...body }: Record<string, unknown> & { cycleId: string }) =>
      api.post(`/cycles/${id}/shipping-legs`, body),
    onSuccess: (res) => {
      // A leg created departed or arrived moves its cycle on (L3).
      void refreshAfterShipmentWrite(queryClient);
      onDone();
      announce(t('createSuccess'), res);
    },
    onError: (error) => addToast(apiError(error, tc('operationFailed')), 'error'),
    onSettled: () => {
      saving.current = false;
    },
  });

  return (
    <Dialog
      data-leg-form={testId}
      cardProps={{ 'data-testid': 'leg-create-form' }}
      title={title}
      subtitle={code ? [code, sequence && tShipment('legHeading', { leg: sequence })].filter(Boolean).join(' · ') : undefined}
      onClose={onDone}
      busy={create.isPending}
      footerStart={handovers ? undefined : <LegCostTotal cost={cost} ordered={Number(shipment?.totals?.ordered) || 0} />}
      footer={
        <>
          <DialogCancel onClick={onDone} disabled={create.isPending} label={tc('cancel')} />
          <DialogPrimary form={formId} pending={create.isPending} disabled={providers.loading} label={t('addLeg')} />
        </>
      }
    >
      <ValidatedForm
        id={formId}
        onSubmit={(e) => {
          e.preventDefault();
          if (saving.current) return;
          const fd = new FormData(e.currentTarget);
          // The leg's first departure, per product (L8).
          const { departureLines, invalid } = departure.read();
          if (invalid) {
            addToast(tShipment('qtyNotNumber', { product: departure.productNames[invalid] ?? '' }), 'error');
            return;
          }
          saving.current = true;
          create.mutate({
            cycleId: String(fd.get('cycleId') ?? ''),
            sequence: Number(fd.get('sequence')),
            origin: fd.get('origin'),
            destination: fd.get('destination'),
            ...providers.fields(fd.get('providerId')),
            trackingRef: fd.get('trackingRef'),
            ...(handovers
              ? { usesHandovers: true }
              : {
                  ...(departure.departedOn ? { departedOn: departure.departedOn, departureLines } : {}),
                  ...readShippingCostFields(fd),
                }),
          });
        }}
        className="space-y-5"
      >
        {fixedCycleId ? (
          <input type="hidden" name="cycleId" value={fixedCycleId} />
        ) : (
          <div>
            <label className="mb-1 block text-sm font-medium text-foreground">
              {t('cycle')}
              <FieldMark required />
            </label>
            <Select
              kind="cycle"
              name="cycleId"
              required
              value={cycleId}
              onChange={(v) => {
                setCycleId(v);
                // Another cycle waits for other goods: start its quantities afresh.
                departure.setTyped({});
              }}
              placeholder={tph('chooseCycle')}
              searchPlaceholder={tph('searchCycles')}
              options={(cycles ?? []).map((c) => ({
                value: c.id,
                label: c.code,
                hint: [c.originType && codeLabel('originType', c.originType), c.status && codeLabel('cycleStatus', c.status)]
                  .filter(Boolean)
                  .join(' · '),
              }))}
            />
          </div>
        )}

        <div className="space-y-3">
          {suggested && (
            <AnswerCards
              name="way"
              legend={t('whichWay')}
              value={onRoute ? 'next' : 'other'}
              onChange={(v) => setWay(v as 'next' | 'other')}
              options={[
                {
                  value: 'next',
                  label: routeText(suggested.origin, suggested.destination),
                  description: t('nextOnRoute'),
                },
                { value: 'other', label: t('anotherWay'), description: t('typePlaces') },
              ]}
            />
          )}
          {onRoute ? (
            <>
              <input type="hidden" name="sequence" value={suggested.sequence} />
              <input type="hidden" name="origin" value={suggested.origin} />
              <input type="hidden" name="destination" value={suggested.destination} />
            </>
          ) : (
            <div className="field-row grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6rem]">
              <PlaceField label={t('origin')} name="origin" value={places.origin} placeholder={tph('origin')} onChange={(origin) => setPlaces((p) => ({ ...p, origin }))} />
              <PlaceField label={t('destination')} name="destination" value={places.destination} placeholder={tph('destination')} onChange={(destination) => setPlaces((p) => ({ ...p, destination }))} />
              <div>
                <label htmlFor={`${formId}-sequence`} className="mb-1 block text-sm font-medium text-foreground">
                  {t('sequence')}
                  <FieldMark required />
                </label>
                <input
                  id={`${formId}-sequence`}
                  type="number"
                  name="sequence"
                  required
                  value={sequence}
                  onChange={(e) => setSequence(e.target.value)}
                  placeholder={tph('legSequence')}
                  className={inputClass}
                />
              </div>
            </div>
          )}
        </div>

        <CarrierField providers={providers} required />

        {handovers ? (
          <p data-testid="leg-handovers-note" className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground">
            {tHandovers('legNoCost')}
          </p>
        ) : (
          <>
            <ShippingCostFields cards defaults={costStart} onCostChange={setCost} />
            <LegDepartureFields state={departure} cycleId={cycleId || undefined} />
          </>
        )}

        <InputField label={t('trackingRef')} name="trackingRef" placeholder={tph('trackingRef')} />
      </ValidatedForm>
    </Dialog>
  );
}

/**
 * Edit a leg: its departure (the first, while it has not left; its day, while
 * it left once), provider, tracking and cost. The cost is shown while the
 * server says it can change (§2, 2026-10-17) — after a receipt with a warning
 * that a change re-prices the cycle, sold units included; when it cannot, the
 * form says why and where a late charge goes instead, and sends no cost.
 */
export function LegEditForm({
  title,
  testId,
  leg,
  onDone,
  onCyclePage = false,
}: {
  /** The dialog's title; the form renders in the shared dialog (§13: it portals out of any form). */
  title: string;
  /** `data-leg-form` on the dialog, for tests. */
  testId?: string;
  leg: LegRow;
  onDone: () => void;
  /** Rendered on the cycle's own page: no links pointing back at it. */
  onCyclePage?: boolean;
}) {
  const t = useTranslations('shipments');
  const tShipment = useTranslations('shipment');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();
  const apiError = useApiError();
  const { addToast } = useToast();
  const announce = useAnnounceStatusMove();
  const queryClient = useQueryClient();
  const providers = useProviders();
  const departure = useLegDeparture(leg.cycleId, leg.id);
  const { data: shipment } = useShipment(leg.cycleId);
  const cost = legCostState(shipment);
  const position = shipment?.legs?.find((l) => l.legId === leg.id);
  const tHandovers = useTranslations('handovers');
  // A leg in handovers (§1, 2026-11-20): no departure, no cost — they are its handovers'.
  const handovers = position?.usesHandovers === true;
  const locked = cost.locked || handovers;
  const [costNow, setCostNow] = useState<LegCostNow | null>(null);
  // Set before the request: `isPending` only disables the button after a render.
  const saving = useRef(false);

  const formId = useId();
  const update = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.put(`/shipping/legs/${leg.id}`, body),
    onSuccess: (res) => {
      // A departure moves the cycle's shipment, its leg statuses and, since
      // L3, the cycle's status too.
      void refreshAfterShipmentWrite(queryClient);
      onDone();
      announce(t('legUpdated'), res);
    },
    onError: (error) => addToast(apiError(error, tc('operationFailed')), 'error'),
    onSettled: () => {
      saving.current = false;
    },
  });

  return (
    <Dialog
      data-leg-form={testId}
      cardProps={{ 'data-testid': 'leg-edit-form' }}
      title={title}
      description={<LegRoute origin={leg.origin} destination={leg.destination} />}
      onClose={onDone}
      busy={update.isPending}
      footerStart={locked ? undefined : <LegCostTotal cost={costNow} ordered={Number(shipment?.totals?.ordered) || 0} />}
      footer={
        <>
          <DialogCancel onClick={onDone} disabled={update.isPending} label={tc('cancel')} />
          <DialogPrimary form={formId} pending={update.isPending} label={tc('save')} />
        </>
      }
    >
      <ValidatedForm
        id={formId}
        onSubmit={(e) => {
          e.preventDefault();
          if (saving.current) return;
          const fd = new FormData(e.currentTarget);
          // A leg that has not left records its first departure, per product,
          // as Record departure does (L8).
          const { departureLines, invalid } = departure.read();
          if (invalid) {
            addToast(tShipment('qtyNotNumber', { product: departure.productNames[invalid] ?? '' }), 'error');
            return;
          }
          // No `status` and no `arrivedOn`: a leg's status is read from what
          // was recorded, and arrivals are deliveries, recorded on the cycle's
          // Shipment panel (BUSINESS_LOGIC §1, 2026-10-10).
          saving.current = true;
          update.mutate({
            ...(handovers ? {} : { departedOn: fd.get('departedOn') || null, departureLines }),
            ...providers.fields(fd.get('providerId')),
            trackingRef: fd.get('trackingRef'),
            ...(locked ? {} : readShippingCostFields(fd)),
          });
        }}
        className="space-y-5"
      >
        {/* The leg's status, read from what was recorded — not a date. */}
        <p data-testid="leg-arrival" className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{t('status')}</span>
          {' · '}
          {codeLabel('legStatus', leg.status)}
          {leg.arrivedOn ? ` · ${formatDate(leg.arrivedOn)}` : ''}
        </p>

        <CarrierField providers={providers} leg={leg} />

        {handovers ? (
          <p data-testid="leg-handovers-note" className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground">
            {tHandovers('editNoCost')}
          </p>
        ) : locked ? (
          <CostLockedNote reason={cost.reason} params={cost.params} />
        ) : (
          <ShippingCostFields
            cards
            onCostChange={setCostNow}
            defaults={{
              costBasis: leg.costBasis ?? 'FLAT',
              ratePerUnit: leg.ratePerUnit ?? '',
              chargeablePieces: leg.chargeablePieces ?? '',
              chargeableWeightKg: leg.chargeableWeightKg ?? '',
              amount: leg.amount ?? '',
              currency: leg.currency ?? 'EGP',
              fxRateToEgp: leg.fxRateToEgp ?? 1,
            }}
            // What actually went on this leg, so a per-piece count is checked
            // against it rather than trusted as typed.
            legPieces={position?.entered || undefined}
          />
        )}
        {cost.recosts && !handovers && (
          <p role="status" data-testid="leg-cost-recost-warning" className="flex items-start gap-1.5 rounded-lg border border-accent-200 bg-accent-50 px-2.5 py-1.5 text-sm text-accent-800">
            <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="min-w-0">{t('costRecostWarning')}</span>
          </p>
        )}

        {/* The same fields Record departure renders on the cycle page (I3, L8): one definition. */}
        {!handovers && (
          <LegDepartureFields
            state={departure}
            cycleId={leg.cycleId}
            defaultDepartedOn={leg.departedOn ?? null}
            linkToCycle={!onCyclePage}
          />
        )}
        {!onCyclePage && (
          <p className="text-xs text-muted-foreground">
            {t('arrivalsAreDeliveries')}{' '}
            <Link href={`/cycles/${leg.cycleId}/details?tab=shipment`} data-testid="leg-open-cycle" className="cursor-pointer font-medium text-primary hover:underline">
              {t('openShipmentPanel')}
            </Link>
          </p>
        )}

        <InputField label={t('trackingRef')} name="trackingRef" defaultValue={leg.trackingRef ?? undefined} placeholder={tph('trackingRef')} />
      </ValidatedForm>
    </Dialog>
  );
}
