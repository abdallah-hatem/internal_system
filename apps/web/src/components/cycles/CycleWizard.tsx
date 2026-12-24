'use client';
import { localName, otherName } from '@/lib/localized-name';
import { useAllRecords } from '@/lib/list-all';
import { offeredOnly } from '@/lib/product-status';
import { Select } from '../ui/select';
import { ChoiceCards } from '../ui/choice-cards';
import { DatePicker } from '../ui/date-picker';
import { useCurrencyRates } from '../../lib/currency-rates';
import { CurrentRateHint } from '../ui/currency-rate-fields';

import { useState, useEffect, useRef, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ShippingCostFields, readShippingCostFields, type LegCost } from '../shipping/ShippingCostFields';
import { api } from '../../lib/api';
import { useToast } from '../ui/toast';
import { selectOnFocus } from '../../lib/select-on-focus';
import { MoneyInput } from '../ui/money-input';
import { Money } from '../ui/money';
import { businessToday, useDateFormat } from '../../lib/dates';
import { useCodeLabel } from '../../lib/labels';
import { statusesToWalk, WIZARD_STATUSES } from './wizard-walk';
import { expectedLegsOf, legCostStart } from './leg-plan';
import { CycleSoFar, type OrderSoFar } from './cycle-so-far';
import { statusMoveOf, useAnnounceStatusMove, type CycleStatusMove } from '../shipment/status-move';
import {
  useCycleWizardDraft,
  draftIsWorthKeeping,
  emptyLineItem,
  type CycleWizardDraft,
  type WizardLineItem,
} from '../../stores/cycle-wizard-draft';
import { Check, Loader2, Plus, Route, Ship, ShoppingCart, Truck, X } from '@/components/ui/icons';

import { useApiError } from '../../lib/api-error';
import { FieldWithQuickCreate } from '../ui/quick-create';
import { RowAction } from '../ui/fields';
import { BackLink } from '../ui/back-link';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '../ui/skeleton';
import { ValidatedForm } from '@/components/ui/validated-form';
import { cn } from '@/lib/utils';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * Three steps, and the last is the shipping. Receiving used to be step 4 and it
 * could only be reached once every leg had arrived — so a cycle set up on the
 * day it was ordered dead-ended there. Receiving now happens on the cycle page,
 * one delivery at a time (spec 2026-10-10, UX #5).
 *
 * DECIDED 2026-10-18 (owner): the Funding step went too. Finishing the
 * shipping step creates the cycle and opens its page, where a note asks for
 * the funding while settling would still be refused for the want of it
 * (BUSINESS_LOGIC §8, `components/cycles/funding-note.tsx`).
 */
const STEPS = [
  { titleKey: 'step1Title', icon: Route },
  { titleKey: 'step2Title', icon: ShoppingCart },
  { titleKey: 'step3Title', icon: Truck },
] as const;

/** The step's card on the page, for the links above to bring into view. */
const stepId = (idx: number) => `cycle-step-${idx + 1}`;

/** The step the wizard ends on. */
const LAST_STEP = STEPS.length - 1;

/** The fields one shipping leg's cost block posts, without the leg prefix. */
const COST_FIELDS = [
  'costBasis',
  'ratePerUnit',
  'chargeablePieces',
  'chargeableWeightKg',
  'amount',
  'currency',
  'fxRateToEgp',
] as const;

/** An FX rate as the order form shows it: four places, or blank. */
const formatRate = (v: unknown) => {
  if (v === '' || v == null) return '';
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(4) : '';
};

/** Every named value in a form, as strings. */
function readForm(form: HTMLFormElement): Record<string, string> {
  const out: Record<string, string> = {};
  new FormData(form).forEach((value, key) => {
    if (typeof value === 'string') out[key] = value;
  });
  return out;
}

type LineItem = WizardLineItem;

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/** The page while a resumed cycle loads: its three cards and the summary beside them, traced. */
function WizardSkeleton() {
  return (
    <SkeletonRegion className="space-y-5">
      <Skeleton className="h-8 w-48 rounded-lg" />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-3 lg:order-last">
          <div className="space-y-4 rounded-xl border border-border bg-card p-4">
            <SkeletonText size="lg" className="w-28" />
            <SkeletonText className="w-40" />
            <SkeletonText className="w-32" />
          </div>
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
        <div className="space-y-5">
          {STEPS.map((step, idx) => (
            <div key={step.titleKey} className="space-y-5 rounded-xl border border-border bg-card p-4 sm:p-6">
              <SkeletonText size="lg" className="w-48" />
              {idx === 1 && repeat(3, (i) => (
                <div key={i}>
                  <SkeletonText className="mb-1 w-28" />
                  <Skeleton className="h-[var(--field-h)] w-full rounded-lg" />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </SkeletonRegion>
  );
}

export default function CycleWizard({ existingCycleId }: { existingCycleId?: string }) {
  const apiError = useApiError();
  const router = useRouter();
  const queryClient = useQueryClient();
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();

  /**
   * Drop the cached cycle lists.
   *
   * The wizard writes cycles but never told the cache, so leaving it landed
   * on a list still showing the state from before — the change was saved and
   * invisible until a manual refresh.
   */
  const refreshCycleCaches = () => {
    void queryClient.invalidateQueries({ queryKey: ['cycles'] });
    void queryClient.invalidateQueries({ queryKey: ['cycle'] });
  };
  const locale = useLocale();
  const t = useTranslations('wizard');
  const tph = useTranslations('placeholders');
  const toast = useToast();
  const announce = useAnnounceStatusMove();

  // Wizard state
  const [cycleId, setCycleId] = useState<string | null>(existingCycleId ?? null);
  const [cycleCode, setCycleCode] = useState<string | null>(null);
  const [originType, setOriginType] = useState<string>('');
  const [poId, setPoId] = useState<string | null>(null);
  const [poReference, setPoReference] = useState<string | null>(null);

  // Step 2 — the order starts with one row to fill in.
  const [lineItems, setLineItems] = useState<LineItem[]>(() => [emptyLineItem()]);

  // Step 2 form state. Held here, not in the inputs, so stepping back and
  // forward keeps what was typed.
  const [poSupplierId, setPoSupplierId] = useState('');
  const [poCurrency, setPoCurrency] = useState('');
  const [poFxRate, setPoFxRate] = useState('');
  const rates = useCurrencyRates();
  // Which saved leg each sequence maps to, so a second pass through step 3
  // updates the legs instead of trying to create them again.
  const [legIds, setLegIds] = useState<Record<number, string>>({});

  // Blank means "today in Cairo" — the default the picker shows. Kept blank
  // rather than filled so an untouched wizard still counts as untouched.
  const [poOrderedOn, setPoOrderedOn] = useState('');

  const [isCreatingLegs, setIsCreatingLegs] = useState(false);
  const [isFinishing, setIsFinishing] = useState(false);

  // The step opened by the save just made: brought into view, once.
  const [justSaved, setJustSaved] = useState<number | null>(null);
  const showStep = (idx: number) => document.getElementById(stepId(idx))?.scrollIntoView({ block: 'start' });
  useEffect(() => {
    if (justSaved === null) return;
    showStep(justSaved);
    setJustSaved(null);
  }, [justSaved]);

  // The legs' costs as typed, for the summary beside the form.
  const [legCosts, setLegCosts] = useState<LegCost[] | null>(null);

  // Resume loading state
  const [isResuming, setIsResuming] = useState(!!existingCycleId);

  // ---------------------------------------------------------------------------
  // The cycle as the server holds it
  // ---------------------------------------------------------------------------

  /**
   * Read for a new cycle too, once step 1 has created it: the orders and legs
   * it already has are what steps 2 and 3 show, whichever way the wizard was
   * opened.
   */
  const {
    data: cycle,
    isLoading: isLoadingCycle,
    refetch: refetchCycle,
  } = useQuery({
    queryKey: ['cycle', cycleId],
    queryFn: () => api.get(`/cycles/${cycleId}`).then((r) => r.data.data ?? r.data),
    enabled: !!cycleId,
  });

  /** Every order on the cycle — a resumed cycle can hold more than one. */
  const savedOrders: any[] = Array.isArray(cycle?.purchaseOrders) ? cycle.purchaseOrders : [];

  /**
   * The step being filled in follows from what is saved: no cycle, no order,
   * then the shipping. All three are on one page (New cycle B, owner
   * 2026-12-22), so there is no going back to a step, and none can be open
   * before the one above it is saved.
   */
  const currentStep = !cycleId ? 0 : !poId && savedOrders.length === 0 ? 1 : LAST_STEP;
  // The leg form reads the saved legs once, as it opens: it waits for them.
  const legsReady = currentStep === LAST_STEP && !!cycle;

  // ---------------------------------------------------------------------------
  // Draft persistence (new cycles only)
  // ---------------------------------------------------------------------------

  /**
   * Resuming an existing cycle loads that cycle from the server, and the server
   * is the truth for it. Only the /cycles/new flow has state that exists
   * nowhere else, so only that flow keeps a draft.
   */
  const isNewWizard = !existingCycleId;
  const draftHydrated = useCycleWizardDraft((s) => s.hydrated);
  const storedDraft = useCycleWizardDraft((s) => s.draft);
  const saveDraft = useCycleWizardDraft((s) => s.save);
  const clearDraft = useCycleWizardDraft((s) => s.clear);
  const saveLegFields = useCycleWizardDraft((s) => s.saveLegFields);
  const clearLegFields = useCycleWizardDraft((s) => s.clearLegFields);
  const unsavedLegs = useCycleWizardDraft((s) =>
    cycleId ? s.legFields[cycleId]?.fields : undefined,
  );
  const draftRestoredRef = useRef(false);
  // Whether this session opened onto restored work, so the wizard can say so.
  const [showRestoredNotice, setShowRestoredNotice] = useState(false);

  const currentDraft: CycleWizardDraft = {
    currentStep,
    maxStepReached: currentStep,
    cycleId,
    cycleCode,
    poId,
    poReference,
    legIds,
    originType,
    poSupplierId,
    poCurrency,
    poFxRate,
    poOrderedOn,
    lineItems,
  };

  const forgetDraft = () => {
    // Mark restored too: a cleared draft must not be restored a second time by
    // the effect below, which would put back what was just discarded.
    draftRestoredRef.current = true;
    setShowRestoredNotice(false);
    clearDraft();
  };

  // Put a saved draft back, once, as soon as localStorage has been read.
  useEffect(() => {
    if (!isNewWizard || !draftHydrated || draftRestoredRef.current) return;
    draftRestoredRef.current = true;

    const draft = storedDraft;
    if (!draftIsWorthKeeping(draft) || !draft) return;

    /**
     * A draft outlives the records it points at.
     *
     * It survives a database reset, a cycle someone else deleted, and a switch
     * between environments — and then restores ids for rows that no longer
     * exist. The wizard came back on step 3 holding a leg id from the old
     * database, and saving tried to UPDATE that leg: "Shipping leg not found",
     * on a step the person had not touched yet and with no way to get past it.
     *
     * So the cycle is confirmed to still exist before any of it is applied.
     * If it has gone, the draft is worthless — there is nothing to resume.
     */
    const apply = (saved?: { purchaseOrders?: { id: string }[] }) => {
      setShowRestoredNotice(true);
      setCycleId(draft.cycleId);
      setCycleCode(draft.cycleCode);
      // An order deleted since is not on the cycle: its step is open again.
      setPoId(saved?.purchaseOrders?.some((o) => o.id === draft.poId) ? draft.poId : null);
      setPoReference(draft.poReference);
      setLegIds(draft.legIds ?? {});
      setOriginType(draft.originType);
      setPoSupplierId(draft.poSupplierId);
      setPoCurrency(draft.poCurrency);
      setPoFxRate(draft.poFxRate);
      setPoOrderedOn(draft.poOrderedOn);
      setLineItems(draft.lineItems.length > 0 ? draft.lineItems : [emptyLineItem()]);
    };

    // Nothing saved server-side yet: there is nothing to go stale.
    if (!draft.cycleId) {
      apply();
      return;
    }

    let cancelled = false;
    api
      .get(`/cycles/${draft.cycleId}`)
      .then((r) => {
        if (!cancelled) apply(r.data.data ?? r.data);
      })
      .catch(() => {
        // The cycle is gone. Drop the draft rather than restoring a wizard
        // that cannot save anything.
        if (!cancelled) forgetDraft();
      });
    return () => {
      cancelled = true;
      // Not restored after all: the check was abandoned before it answered.
      // React's development mode mounts every effect twice — run, clean up,
      // run — and with the ref left set, the second run returned early, so the
      // draft was never put back and a reload landed on an empty step 1.
      draftRestoredRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per hydrated draft; forgetDraft is stable in effect
  }, [isNewWizard, draftHydrated, storedDraft]);

  // Keep the saved draft in step with the form.
  //
  // Waits for the restore above: saving first would write the wizard's empty
  // initial state over the draft it is about to read.
  useEffect(() => {
    if (!isNewWizard || !draftHydrated || !draftRestoredRef.current) return;
    if (!draftIsWorthKeeping(currentDraft)) return;
    saveDraft(currentDraft);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- currentDraft is rebuilt every render; its fields are listed
  }, [
    isNewWizard,
    draftHydrated,
    currentStep,
    cycleId,
    cycleCode,
    poId,
    poReference,
    legIds,
    originType,
    poSupplierId,
    poCurrency,
    poFxRate,
    poOrderedOn,
    lineItems,
  ]);

  // The currency the purchase order step is showing: the one already chosen on
  // this order, or failing that the cycle's own.
  const effectivePoCurrency = poCurrency || cycle?.currency || '';

  // Fill in the rate for a currency that is already selected. Resuming a cycle
  // set to AED preselected the currency but left the rate blank, because the
  // rate was only ever filled by the act of changing the currency — so the one
  // case where nothing needs changing was the case it did not cover. A rate
  // already on the order is left alone.
  useEffect(() => {
    if (!effectivePoCurrency || effectivePoCurrency === 'EGP') return;
    const known = rates[effectivePoCurrency];
    if (known == null) return;
    setPoFxRate((prev) => (prev ? prev : formatRate(known)));
  }, [effectivePoCurrency, rates]);

  /**
   * A resumed cycle's ids, once it is read. A cycle past the wizard's reach (being received, sold
   * or settled) opens on its own page instead: there is nothing left here for
   * it, and the old success screen only said so after a click.
   */
  useEffect(() => {
    if (!cycle || !isResuming) return;

    if (!WIZARD_STATUSES.includes(cycle.status)) {
      // Keep the query (?part=remainder opens the Remainder tab).
      const query = typeof window === 'undefined' ? '' : window.location.search;
      router.replace(`/${locale}/cycles/${cycle.id}/details${query}`);
      return;
    }

    setCycleCode(cycle.code);
    setOriginType(cycle.originType ?? '');

    const orders: any[] = cycle.purchaseOrders ?? [];
    const legs: any[] = cycle.shippingLegs ?? [];
    if (orders.length > 0) {
      setPoId(orders[0].id);
      setPoReference(orders[0].reference);
    }
    setLegIds(Object.fromEntries(legs.map((l: any) => [l.sequence, l.id])));
    setIsResuming(false);
  }, [cycle, isResuming, locale, router]);

  // ---------------------------------------------------------------------------
  // Queries
  // ---------------------------------------------------------------------------

  const { items: suppliers } = useAllRecords(['suppliers'], '/suppliers', undefined, {
    enabled: currentStep >= 1,
  });
  const { items: products } = useAllRecords(['products'], '/products', undefined, {
    enabled: currentStep >= 1,
  });

  const { data: providers = [] } = useQuery({
    queryKey: ['providers'],
    queryFn: () => api.get('/providers').then((r) => r.data.data ?? r.data),
    enabled: currentStep === 2,
  });

  // ---------------------------------------------------------------------------
  // Mutations
  // ---------------------------------------------------------------------------

  const createCycleMutation = useMutation({
    mutationFn: (data: any) => api.post('/cycles', data),
    onSuccess: (res) => {
      const result = res.data.data ?? res.data;
      setCycleId(result.id);
      setCycleCode(result.code);
      refreshCycleCaches();
      setJustSaved(1);
      toast.success(t('cycleCreated'));
    },
    onError: (err: any) => {
      toast.error(apiError(err, t('createCycleFailed')));
    },
  });

  const createPoMutation = useMutation({
    mutationFn: (data: any) => api.post(`/cycles/${cycleId}/purchases`, data),
    onSuccess: (res) => {
      const result = res.data.data ?? res.data;
      setPoId(result.id);
      setPoReference(result.reference);
      refreshCycleCaches();
      setJustSaved(2);
      // Step 2 shows the saved order from here on, and step 3 seeds its piece
      // counts from it.
      void refetchCycle();
      toast.success(t('purchaseCreated'));
    },
    onError: (err: any) => {
      toast.error(apiError(err, t('createPurchaseFailed')));
    },
  });

  // ---------------------------------------------------------------------------
  // Step handlers
  // ---------------------------------------------------------------------------

  const handleStep1Submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setOriginType(fd.get('originType') as string);

    // No start date is asked for: a cycle starts when it is set up, and the
    // API dates it today when the field is omitted. Leaving it blank was
    // already what nearly every cycle did.
    createCycleMutation.mutate({
      originType: fd.get('originType'),
      currency: fd.get('currency'),
    });
  };

  const handleStep2Submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);

    // Require at least one line item
    if (lineItems.length === 0) {
      toast.error(t('addAtLeastOneItem'));
      return;
    }

    createPoMutation.mutate({
      supplierId: fd.get('supplierId'),
      currency: fd.get('currency'),
      fxRateToEgp: Number(fd.get('fxRateToEgp')),
      orderedOn: fd.get('orderedOn'),
      items: lineItems,
    });
  };

  // A China cycle moves in two legs (China->UAE, then UAE->Egypt); a UAE-direct
  // cycle has only the UAE->Egypt leg. Each leg carries its own cost.
  // The places are the route's, written once (`leg-plan.ts`).
  const legPlan = expectedLegsOf(originType).map((l) => ({
    ...l,
    label: l.destination.includes('Egypt') ? t('legUaeToEgypt') : t('legChinaToUae'),
  }));

  // What the cycle actually bought, used to prefill each leg's piece count:
  // every saved order's lines, or the lines being typed before there is one.
  const savedPieces = savedOrders.reduce(
    (sum: number, po: any) =>
      sum +
      (po.items ?? []).reduce((s: number, item: any) => s + Number(item.orderedQty || 0), 0),
    0,
  );
  const orderedPieces =
    savedPieces > 0
      ? savedPieces
      : lineItems.reduce((sum, item) => sum + Number(item.orderedQty || 0), 0);

  // ---------------------------------------------------------------------------
  // Step 3 — what was typed and not saved survives leaving the step
  // ---------------------------------------------------------------------------

  /**
   * The leg form is uncontrolled: its fields, and the cost block's own state,
   * read their starting values once. So going back to the order, or out to the
   * list and in again, used to drop everything typed here.
   *
   * After each interaction the form is read and whatever differs from what it
   * opened with is kept in the draft store for this cycle; the next visit
   * starts from that. Saving the legs clears it.
   */
  const legFormRef = useRef<HTMLFormElement | null>(null);
  const legBaselineRef = useRef<Record<string, string> | null>(null);
  /**
   * Saving the legs is finishing now (2026-10-18), and the form stays on
   * screen until the cycle's page opens. The click on Finish schedules one
   * more "remember what was typed" a tick later, which landed after the save
   * had cleared it — so the saved legs came back as unsaved edits. Nothing is
   * remembered while saving.
   */
  const savingLegsRef = useRef(false);

  /** The cost of each leg as its form reads now. */
  const readLegCosts = () => {
    const form = legFormRef.current;
    if (!form) return;
    const fields = readForm(form);
    setLegCosts(
      legPlan.map((leg) =>
        Object.fromEntries(COST_FIELDS.map((k) => [k, fields[`leg${leg.sequence}_${k}`]])) as LegCost,
      ),
    );
  };

  useEffect(() => {
    if (!legsReady) {
      legBaselineRef.current = null;
      return;
    }
    // After the children have rendered their hidden inputs.
    const id = window.setTimeout(() => {
      if (!legFormRef.current) return;
      legBaselineRef.current = readForm(legFormRef.current);
      readLegCosts();
    }, 0);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening of the step; readLegCosts reads the form
  }, [legsReady]);

  const rememberLegFields = () => {
    if (!cycleId) return;
    // A tick later: a date or option picked by click lands in its hidden input
    // on the render after the event.
    window.setTimeout(() => {
      readLegCosts();
      const form = legFormRef.current;
      const baseline = legBaselineRef.current;
      if (!form || !baseline || savingLegsRef.current) return;
      const now = readForm(form);
      const before = useCycleWizardDraft.getState().legFields[cycleId]?.fields ?? {};
      const kept: Record<string, string> = {};
      for (const [name, value] of Object.entries(now)) {
        if (value !== baseline[name] || name in before) kept[name] = value;
      }
      saveLegFields(cycleId, kept);
    }, 0);
  };

  const typedLeg = (name: string): string | undefined => unsavedLegs?.[name];

  const legCostDefaults = (prefix: string, existing: any, sequence: number) => {
    const saved = existing
      ? {
          costBasis: existing.costBasis ?? 'PER_PIECE',
          ratePerUnit: existing.ratePerUnit ?? '',
          chargeablePieces: existing.chargeablePieces ?? '',
          chargeableWeightKg: existing.chargeableWeightKg ?? '',
          amount: existing.amount ?? '',
          currency: existing.currency ?? 'EGP',
          fxRateToEgp: existing.fxRateToEgp ?? 1,
        }
      : undefined;
    const typed = Object.fromEntries(
      COST_FIELDS.filter((k) => typedLeg(`${prefix}${k}`) !== undefined).map((k) => [
        k,
        typedLeg(`${prefix}${k}`),
      ]),
    );
    // A leg not saved yet starts from where it leaves (leg-plan.ts); what was
    // typed always wins over that, and a saved leg keeps its own values.
    return { ...(saved ?? legCostStart(originType || cycle?.originType, sequence)), ...typed };
  };

  const handleStep3Submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);

    const payloads = legPlan.map((leg) => {
      const prefix = `leg${leg.sequence}_`;
      const str = (k: string) => String(fd.get(`${prefix}${k}`) || '');
      return {
        sequence: leg.sequence,
        origin: str('origin'),
        destination: str('destination'),
        // Both: the id is the link, the name is what the leg displays. Only
        // the name was sent before, so provider_id was null on every leg the
        // wizard made — a provider's shipments could not be found from the
        // provider, and the delete guard counts through exactly that relation,
        // so it called every provider unused and let them be deleted.
        // `name:<x>` is the leg's own unlinked provider offered back to it, so
        // it carries no id — sending it as one would be a foreign key that
        // does not exist.
        providerId: str('providerId').startsWith('name:') ? undefined : str('providerId') || undefined,
        provider: str('providerId').startsWith('name:')
          ? str('providerId').slice(5)
          : providerList.find((pr: any) => pr.id === str('providerId'))?.name,
        trackingRef: str('trackingRef') || undefined,
        departedOn: str('departedOn') || undefined,
        // An arrival date is turned into a delivery of everything still on the
        // way by the server (B2); it is not a status this form sets.
        arrivedOn: str('arrivedOn') || undefined,
        ...readShippingCostFields(fd, prefix),
      };
    });

    setIsCreatingLegs(true);
    savingLegsRef.current = true;
    try {
      const savedIds: Record<number, string> = {};
      let updated = false;
      // A leg saved departed or arrived moves the cycle on by itself (L3); the
      // toast says where it ended up after the last one.
      let moved: CycleStatusMove | null = null;

      for (const body of payloads) {
        // A leg already saved for this sequence is edited, not recreated.
        // Returning early here instead — which is what this did — threw away
        // every change made on a second visit: dates, provider, costs, all of
        // it, with a success step and no warning.
        const existingId =
          legIds[body.sequence] ??
          cycle?.shippingLegs?.find((l: any) => l.sequence === body.sequence)?.id;

        // `sequence` identifies the leg and is uniquely constrained, so an
        // update must not carry it — the endpoint rejects it outright.
        const { sequence: _sequence, ...updatable } = body;
        void _sequence;

        // An id can outlive the leg — a restored draft, or someone deleting it
        // in another tab. Falling back to creating is better than refusing to
        // save: the person wanted this leg recorded, and it is not there.
        let res;
        let wasUpdate = Boolean(existingId);
        if (existingId) {
          try {
            res = await api.put(`/shipping/legs/${existingId}`, updatable);
          } catch (err: any) {
            if (err?.response?.status !== 404) throw err;
            wasUpdate = false;
            res = await api.post(`/cycles/${cycleId}/shipping-legs`, body);
          }
        } else {
          res = await api.post(`/cycles/${cycleId}/shipping-legs`, body);
        }

        if (wasUpdate) updated = true;
        const move = statusMoveOf(res);
        if (move?.moved || move?.stoppedAt) {
          const earlier = moved as CycleStatusMove | null;
          moved = { ...move, from: earlier?.from ?? move.from, moved: Boolean(earlier?.moved || move.moved) };
        }
        const saved = res.data.data ?? res.data;
        savedIds[body.sequence] = saved.id ?? existingId;
      }

      setLegIds((prev) => ({ ...prev, ...savedIds }));
      // Saved: nothing typed here is unsaved any more.
      if (cycleId) clearLegFields(cycleId);
      refreshCycleCaches();
      // The cycle query holds the legs the form reads back; without this the
      // next visit would show what was on screen before this save.
      await refetchCycle();
      // One toast for finishing, below. A leg that moved the cycle by itself
      // (L3) still says where it ended up, as it always did.
      if (moved) {
        announce(
          updated
            ? t('legsUpdated', { count: payloads.length })
            : t('legsCreated', { count: payloads.length }),
          { data: { cycleStatus: moved } },
        );
      }
    } catch (err: any) {
      toast.error(apiError(err, t('saveShippingLegsFailed')));
      setIsCreatingLegs(false);
      savingLegsRef.current = false;
      return;
    }
    setIsCreatingLegs(false);
    await handleFinish();
  };

  /**
   * Finish, once the legs are saved: move the cycle as far as its dates allow,
   * and open the cycle's page — where the funding is asked for (2026-10-18).
   *
   * No dates → it stays PURCHASING with its order a draft (§15). A departure →
   * In transit, which confirms the order. Arrival dates already became
   * deliveries when the legs were saved, so the walk reaches Arrived UAE /
   * Arrived Egypt only when the server's gates say the goods got there — and
   * never past Arrived Egypt: receiving is the cycle page's job.
   */
  const handleFinish = async () => {
    if (!cycleId || isFinishing) return;
    setIsFinishing(true);
    try {
      const fresh = await api.get(`/cycles/${cycleId}`).then((r) => r.data.data ?? r.data);
      let status: string = fresh.status;
      for (const next of statusesToWalk(fresh.originType, fresh.status, fresh.shippingLegs ?? [])) {
        await api.post(`/cycles/${cycleId}/transition`, { status: next });
        status = next;
      }

      refreshCycleCaches();
      clearLegFields(cycleId);
      if (isNewWizard) forgetDraft();
      toast.success(t('finished', { status: codeLabel('cycleStatus', status) }));
      router.push(`/${locale}/cycles/${cycleId}/details`);
    } catch (err: any) {
      refreshCycleCaches();
      void refetchCycle();
      toast.error(apiError(err, t('finishFailed')));
      setIsFinishing(false);
      savingLegsRef.current = false;
    }
  };

  // ---------------------------------------------------------------------------
  // Line item helpers (Step 2)
  // ---------------------------------------------------------------------------

  const addLineItem = () => {
    setLineItems((prev) => [...prev, emptyLineItem()]);
  };

  const updateLineItem = (idx: number, field: keyof LineItem, value: any) => {
    setLineItems((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, [field]: value } : item)),
    );
  };

  const removeLineItem = (idx: number) => {
    setLineItems((prev) => prev.filter((_, i) => i !== idx));
  };

  // ---------------------------------------------------------------------------
  // Reset
  // ---------------------------------------------------------------------------

  const handleStartAnother = () => {
    forgetDraft();
    // `originType` was a field this reset forgot, and `draftIsWorthKeeping` returns true on `originType` alone — so the
    // save effect below, which fires on any of these, wrote the draft straight
    // back after it had just been discarded. "Start over" has to leave nothing
    // that counts as a draft, or it is a button that appears to work.
    setOriginType('');
    setCycleId(null);
    setCycleCode(null);
    setPoId(null);
    setPoReference(null);
    setLegIds({});
    setLineItems([emptyLineItem()]);
    setPoSupplierId('');
    setPoCurrency('');
    setPoFxRate('');
    setPoOrderedOn('');
  };

  // ---------------------------------------------------------------------------
  // Derived
  // ---------------------------------------------------------------------------

  const supplierList: any[] = Array.isArray(suppliers) ? suppliers : [];
  const providerList: any[] = Array.isArray(providers) ? providers : [];

  // Per leg, keyed by the field prefix, so a provider created from inside one
  // leg's form does not land on the other leg of a China cycle.
  const [legProviderIds, setLegProviderIds] = useState<Record<string, string>>({});
  const setLegProviderId = (prefix: string, id: string) =>
    setLegProviderIds((prev) => ({ ...prev, [prefix]: id }));

  /**
   * The providers to choose from, plus whatever this leg already says.
   *
   * A leg saved before the pickers carried ids knows only a provider NAME, and
   * that name need not match any provider record — legs were created with free
   * text for a long time. Offering only real providers left the required field
   * empty for those legs, so the browser silently refused to submit and the leg
   * could no longer be edited at all: dates, costs, tracking, none of it.
   *
   * The stray name is offered back as `name:<whatever>`, which resolves to no
   * provider id — the leg keeps displaying what it always did, and picking a
   * real provider from the list links it properly.
   */
  const providerOptions = (current?: string) => {
    const options = providerList.map((pr: any) => ({
      value: pr.id,
      label: pr.name,
      hint: pr.contactPerson ?? undefined,
    }));
    if (current && !providerList.some((pr: any) => pr.name === current)) {
      options.unshift({ value: `name:${current}`, label: current, hint: undefined });
    }
    return options;
  };
  // A switched-off product takes no new purchase-order line (§3, 2026-10-14).
  const productList: any[] = Array.isArray(products) ? offeredOnly(products) : [];

  // The cycle's own currency: what step 1 chose, not what one order was paid in.
  const cycleCurrency: string = cycle?.currency ?? poCurrency;
  const ordersSoFar: OrderSoFar[] =
    savedOrders.length > 0
      ? savedOrders.map((po) => ({ supplier: po.supplier?.name, currency: po.currency, fxRateToEgp: po.fxRateToEgp, lines: po.items ?? [] }))
      : [{ supplier: supplierList.find((x) => x.id === poSupplierId)?.name, currency: effectivePoCurrency, fxRateToEgp: poFxRate, lines: lineItems }];

  const isStep1Loading = createCycleMutation.isPending;
  const isStep2Loading = createPoMutation.isPending;
  const isStep3Loading = isCreatingLegs;

  // ---------------------------------------------------------------------------
  // Loading state for resume
  // ---------------------------------------------------------------------------

  const leavingForCyclePage =
    isResuming && !!cycle && !WIZARD_STATUSES.includes(cycle.status);
  if ((isResuming && isLoadingCycle) || leavingForCyclePage) {
    return <WizardSkeleton />;
  }

  // ---------------------------------------------------------------------------
  // Render: Wizard
  // ---------------------------------------------------------------------------

  return (
    <div className="space-y-5">
      {/* A cycle that exists has a page of its own, and the list now opens
          that page; this is the way back to it without finishing the wizard.
          Leaving keeps what was typed — the draft store holds it. */}
      {existingCycleId && (
        <BackLink
          label={t('backToCycle')}
          onClick={() => router.push(`/${locale}/cycles/${existingCycleId}/details`)}
        />
      )}

      {/* Restored draft.

          Reopening onto a half-filled form with no explanation reads as a bug,
          and there has to be a way out that isn't "clear it by hand". */}
      {showRestoredNotice && (
        <div
          data-testid="wizard-draft-restored"
          className="flex items-center justify-between gap-4 rounded-xl border border-warning/40 bg-warning/12 px-4 py-3"
        >
          <p className="text-sm text-foreground">
            {t('draftRestored')}
          </p>
          <button
            type="button"
            onClick={() => {
              forgetDraft();
              handleStartAnother();
            }}
            className="shrink-0 text-sm font-medium text-foreground underline hover:no-underline"
          >
            {t('draftDiscard')}
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h1 className="text-2xl font-bold text-foreground">{existingCycleId ? t('setUpCycle') : t('newCycle')}</h1>
        <nav aria-label={t('steps')} className="flex flex-wrap gap-x-4 gap-y-1">
          {STEPS.map((step, idx) => {
            const Icon = step.icon;
            const open = idx <= currentStep;
            return (
              <button
                key={step.titleKey}
                type="button"
                onClick={() => showStep(idx)}
                disabled={!open}
                aria-current={idx === currentStep ? 'step' : undefined}
                className={cn(
                  'inline-flex min-h-9 items-center gap-1.5 rounded-md text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                  idx === currentStep ? 'font-semibold text-primary' : open ? 'text-foreground hover:underline' : 'cursor-not-allowed text-muted-foreground',
                )}
              >
                <Icon className="size-4" />
                {t(step.titleKey)}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <CycleSoFar
        code={cycleCode}
        originType={originType || cycle?.originType || ''}
        currency={cycleCurrency}
        rate={rates[cycleCurrency]}
        orders={ordersSoFar}
        legs={legCosts ?? (cycle?.shippingLegs?.length ? cycle.shippingLegs : legPlan.map(() => ({})))}
      />
      <div className="min-w-0 space-y-5">
        <Step idx={0} current={currentStep} title={t('cycleInformation')} waits="">
        {currentStep > 0 ? (
          // Saved: these are the cycle's now, and nothing changes them, so they
          // are not offered as a form whose edits would quietly not be sent.
          <dl data-testid="wizard-saved-info" className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">{t('originType')}</dt>
              <dd className="mt-0.5 font-medium text-foreground">
                {(originType || cycle?.originType) === 'UAE_DIRECT' ? t('routeUaeDirect') : t('routeChina')}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t('currency')}</dt>
              <dd className="mt-0.5 font-medium text-foreground">{cycleCurrency || '—'}</dd>
            </div>
          </dl>
        ) : (
          <ValidatedForm onSubmit={handleStep1Submit} className="space-y-5">
            {/* Cards, not dropdowns (owner 2026-10-24): two routes, three
                currencies, each seen at once. Real radios underneath, so the
                form, the keyboard and a screen reader work as before. */}
            <ChoiceCards
              name="originType"
              required
              legend={<>{t('originType')} <span className="text-destructive">*</span></>}
              value={originType || cycle?.originType || ''}
              onChange={setOriginType}
              options={[
                { value: 'CHINA', label: t('china'), description: t('routeChina'), icon: Ship },
                { value: 'UAE_DIRECT', label: t('uaeDirect'), description: t('routeUaeDirect'), icon: Truck },
              ]}
            />

            <ChoiceCards
              name="currency"
              required
              legend={<>{t('currency')} <span className="text-destructive">*</span></>}
              value={effectivePoCurrency}
              onChange={setPoCurrency}
              // Stacked on a phone: three side by side left no room for the rate.
              columns="sm:grid-cols-3"
              options={[
                { value: 'CNY', label: 'CNY', mark: '¥' },
                { value: 'AED', label: 'AED', mark: 'د.إ' },
                { value: 'USD', label: 'USD', mark: '$' },
              ].map((o) => ({
                ...o,
                // Isolated left-to-right: in Arabic the figure and "EGP" swapped places.
                description: rates[o.value] != null ? <bdi dir="ltr">{rates[o.value]} EGP</bdi> : t('noRateSet'),
              }))}
            />

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={isStep1Loading}
                className="main-button inline-flex items-center justify-center gap-2 bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isStep1Loading && <Loader2 className="h-4 w-4 animate-spin" />}
                {t('saveAndContinueBtn')}
              </button>
            </div>
          </ValidatedForm>
        )}

        </Step>

        <Step idx={1} current={currentStep} title={t('purchaseOrder')} waits={t('orderWaits')}>
        {/* The orders already on the cycle: every one of them, not the first.
            They are saved records, so they are shown as they are rather than
            offered as a form whose edits would then quietly not be sent. */}
        {currentStep > 1 && (
          <div className="space-y-3">
            {savedOrders.length === 0 && <SkeletonText className="w-48" />}
              {savedOrders.map((po: any) => (
                <div
                  key={po.id}
                  data-testid="wizard-saved-order"
                  className="space-y-2 rounded-xl border border-border p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-sm font-semibold text-foreground">
                      {po.reference}
                    </span>
                    <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                      {codeLabel('orderStatus', po.status)}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    <bdi>{po.supplier?.name ?? '—'}</bdi> · <bdi>{formatDate(po.orderedOn)}</bdi>
                  </p>
                  <ul className="divide-y divide-border">
                    {(po.items ?? []).map((item: any) => (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm"
                      >
                        <bdi className="min-w-0 break-words text-foreground">
                          {localName(item.product, locale) || '—'}
                        </bdi>
                        <span className="text-muted-foreground">
                          {t('orderLine', { qty: Number(item.orderedQty) })}{' '}
                          <Money value={item.unitPrice} currency={po.currency} />
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
          </div>
        )}

        {/* The order's form.

            No remount key on the form. It existed to make the pickers pick up
            a value loaded from an existing order, which controlled inputs do
            on their own — and remounting cleared whatever else had been typed:
            choosing a currency wiped the supplier chosen a moment earlier. */}
        {currentStep === 1 && (
          <ValidatedForm onSubmit={handleStep2Submit} className="space-y-5">

            <div className="field-row grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">
                  {t('supplier')} <span className="text-destructive">*</span>
                </label>
                <FieldWithQuickCreate
                  entity="supplier"
                  onCreated={(sup) => setPoSupplierId(sup.id)}
                >
                <Select
                  kind="supplier"
                  key={poSupplierId || 'empty-supplier'}
                  name="supplierId"
                  required
                  value={poSupplierId}
                  onChange={setPoSupplierId}
                  placeholder={t('selectSupplier')}
                  searchPlaceholder={tph('searchSuppliers')}
                  options={supplierList.map((s: any) => ({
                    value: s.id,
                    label: s.name,
                    hint: s.contactPerson ?? undefined,
                  }))}
                />
                </FieldWithQuickCreate>
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground mb-1">
                  {t('currency')} <span className="text-destructive">*</span>
                </label>
                <Select
                  kind="currency"
                  name="currency"
                  required
                  value={effectivePoCurrency}
                  placeholder={t('selectCurrency')}
                  onChange={(v) => {
                    setPoCurrency(v);
                    // Fill the rate in from the currency. It stays editable —
                    // the order is costed at the rate it was actually agreed at.
                    setPoFxRate(v === 'EGP' ? formatRate(1) : rates[v] != null ? formatRate(rates[v]) : '');
                  }}
                  options={['CNY', 'AED', 'USD', 'EGP'].map((c) => ({
                    value: c,
                    label: c,
                    hint: c === 'EGP' ? undefined : rates[c] != null ? `${rates[c]} EGP` : t('noRateSet'),
                  }))}
                />
              </div>
            </div>

            <div className="field-row grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">
                  {t('fxRateToEgp')} <span className="text-destructive">*</span>
                </label>
                <input
                  type="number"
                  name="fxRateToEgp"
                  required
                  step="0.0001"
                  placeholder={tph('fxRate')}
                  value={poFxRate}
                  onChange={(e) => setPoFxRate(e.target.value)}
                  className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  {effectivePoCurrency && rates[effectivePoCurrency] != null
                    ? <CurrentRateHint currency={effectivePoCurrency} rate={rates[effectivePoCurrency]} />
                    : effectivePoCurrency
                      ? t('noRateRecorded', { currency: effectivePoCurrency })
                      : t('pickCurrencyFirst')}
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground mb-1">
                  {t('orderedDate')} <span className="text-destructive">*</span>
                </label>
                {/* Today in Cairo unless changed (§7a); an order cannot be
                    dated forward, so neither can the picker. */}
                <DatePicker
                  name="orderedOn"
                  required
                  disableFuture
                  value={poOrderedOn || businessToday()}
                  onChange={setPoOrderedOn}
                />
              </div>
            </div>

            {/* Line Items */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-foreground">{t('lineItems')}</h3>
                <button
                  type="button"
                  onClick={addLineItem}
                  className="inline-flex items-center gap-1 text-xs text-primary hover:opacity-80 font-medium"
                >
                  <Plus className="h-3.5 w-3.5" /> {t('addItem')}
                </button>
              </div>

              {lineItems.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4 border border-dashed border-border rounded-lg">
                  {t('noItemsYet')}
                </p>
              ) : (
                <div className="space-y-3">
                  {lineItems.map((item, idx) => (
                    <div
                      key={idx}
                      data-testid="wizard-line-item"
                      className="field-row flex flex-wrap gap-2 bg-muted/50 rounded-lg p-3 sm:flex-nowrap"
                    >
                      <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
                        <label className="block text-xs text-muted-foreground mb-1">
                          {t('product')}
                        </label>
                        <FieldWithQuickCreate
                          entity="product"
                          onCreated={(prod) => updateLineItem(idx, 'productId', prod.id)}
                        >
                        <Select
                          kind="product"
                          value={item.productId}
                          onChange={(v) => updateLineItem(idx, 'productId', v)}
                          required
                          placeholder={t('selectProduct')}
                          searchPlaceholder={tph('searchProducts')}
                          options={productList.map((p: any) => ({
                            value: p.id,
                            label: localName(p, locale),
                            hint: p.sku,
                            imageKey: p.primaryImageKey,
                            keywords: otherName(p, locale),
                          }))}
                        />
                        </FieldWithQuickCreate>
                      </div>

                      <div className="min-w-0 flex-1 sm:w-20 sm:flex-none">
                        <label className="block text-xs text-muted-foreground mb-1">
                          {t('qty')}
                        </label>
                        <input
                          type="number"
                          placeholder={tph('quantity')}
                          data-field="orderedQty"
                          value={item.orderedQty || ''}
                          onChange={(e) =>
                            updateLineItem(idx, 'orderedQty', Number(e.target.value))
                          }
                          {...selectOnFocus}
                          required
                          min="1"
                          className="w-full border border-border rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                        />
                      </div>

                      <div className="min-w-0 flex-1 sm:w-24 sm:flex-none">
                        <label className="block text-xs text-muted-foreground mb-1">
                          {t('unitPrice')}
                        </label>
                        <MoneyInput
                          data-field="unitPrice"
                          placeholder={tph('money')}
                          value={item.unitPrice || ''}
                          onChange={(raw) => updateLineItem(idx, 'unitPrice', Number(raw))}
                          required
                          className="w-full rounded-lg border border-border px-2 py-1.5 text-start text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                        />
                      </div>

                      <div className="min-w-0 flex-1 sm:w-20 sm:flex-none">
                        <label className="block text-xs text-muted-foreground mb-1">
                          {t('discount')}
                        </label>
                        <MoneyInput
                          data-field="discount"
                          placeholder={tph('discount')}
                          value={item.discount || ''}
                          onChange={(raw) => updateLineItem(idx, 'discount', Number(raw))}
                          className="w-full rounded-lg border border-border px-2 py-1.5 text-start text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                        />
                      </div>

                      <RowAction labelClassName="block text-xs text-muted-foreground mb-1">
                        <button
                          type="button"
                          onClick={() => removeLineItem(idx)}
                          aria-label={t('removeItem')}
                          className="p-1.5 text-destructive hover:opacity-80"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </RowAction>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={isStep2Loading}
                className="main-button inline-flex items-center justify-center gap-2 bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isStep2Loading && <Loader2 className="h-4 w-4 animate-spin" />}
                {t('saveAndContinueBtn')}
              </button>
            </div>
          </ValidatedForm>
        )}

        </Step>

        <Step idx={2} current={currentStep} title={t('shipping')} waits={t('shippingWaits')}>
        {/* Every date here is optional: a cycle set up
            the day it is ordered has none yet, and finishing then leaves it in
            Purchasing. */}
        {currentStep === LAST_STEP && !legsReady && <SkeletonText className="w-48" />}
        {legsReady && (
          <ValidatedForm
            ref={legFormRef}
            onSubmit={handleStep3Submit}
            onChange={rememberLegFields}
            onClick={rememberLegFields}
            onKeyUp={rememberLegFields}
            className="space-y-6"
          >
            <p className="text-sm text-muted-foreground">
              {originType === 'UAE_DIRECT' ? t('oneLegNote') : t('twoLegNote')}
            </p>

            {legPlan.map((leg) => {
              const prefix = `leg${leg.sequence}_`;
              const existing = cycle?.shippingLegs?.find(
                (l: any) => l.sequence === leg.sequence,
              );
              return (
                <div
                  key={leg.sequence}
                  data-testid={`wizard-leg-${leg.sequence}`}
                  // A card from sm up; on a phone a section under a rule, so the
                  // fields keep the step card's full width instead of losing
                  // another border and padding on each side.
                  className="space-y-4 border-t border-border pt-4 sm:rounded-xl sm:border sm:p-4"
                >
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-semibold">
                      {leg.sequence}
                    </span>
                    <h3 className="text-sm font-semibold text-foreground">{leg.label}</h3>
                  </div>

                  <div className="field-row grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-foreground mb-1">
                        {t('shippingProvider')} <span className="text-destructive">*</span>
                      </label>
                      <FieldWithQuickCreate
                        entity="provider"
                        onCreated={(pr) => setLegProviderId(prefix, pr.id)}
                      >
                      <Select
                        kind="provider"
                        name={`${prefix}providerId`}
                        required
                        // A provider chosen or created here wins; then one
                        // picked on an earlier visit and not saved; otherwise
                        // the leg's own, which for an older leg may be only a
                        // name.
                        value={
                          legProviderIds[prefix] ??
                          typedLeg(`${prefix}providerId`) ??
                          existing?.providerId ??
                          providerList.find((pr: any) => pr.name === existing?.provider)?.id ??
                          (existing?.provider ? `name:${existing.provider}` : '')
                        }
                        onChange={(v) => setLegProviderId(prefix, v)}
                        placeholder={t('selectShippingProvider')}
                        searchPlaceholder={tph('searchProviders')}
                        options={providerOptions(existing?.provider)}
                      />
                      </FieldWithQuickCreate>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-foreground mb-1">
                        {t('trackingReference')}{' '}
                        <span className="text-muted-foreground text-xs font-normal">{t('optional')}</span>
                      </label>
                      <input
                        type="text"
                        name={`${prefix}trackingRef`}
                        defaultValue={typedLeg(`${prefix}trackingRef`) ?? existing?.trackingRef ?? ''}
                        placeholder={tph('trackingRef')}
                        className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                      />
                    </div>
                  </div>

                  <div className="field-row grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-foreground mb-1">
                        {t('origin')} <span className="text-destructive">*</span>
                      </label>
                      <input
                        type="text"
                        name={`${prefix}origin`}
                        required
                        defaultValue={typedLeg(`${prefix}origin`) ?? existing?.origin ?? leg.origin}
                        placeholder={tph('origin')}
                        className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-foreground mb-1">
                        {t('destination')} <span className="text-destructive">*</span>
                      </label>
                      <input
                        type="text"
                        name={`${prefix}destination`}
                        required
                        defaultValue={
                          typedLeg(`${prefix}destination`) ?? existing?.destination ?? leg.destination
                        }
                        placeholder={tph('destination')}
                        className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                      />
                    </div>
                  </div>

                  <div className="field-row grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-foreground mb-1">
                        {t('departedOn')}{' '}
                        <span className="text-muted-foreground text-xs font-normal">{t('optional')}</span>
                      </label>
                      <DatePicker
                        name={`${prefix}departedOn`}
                        disableFuture
                        defaultValue={
                          typedLeg(`${prefix}departedOn`) ?? existing?.departedOn?.slice(0, 10)
                        }
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-foreground mb-1">
                        {t('arrivedOn')}{' '}
                        <span className="text-muted-foreground text-xs font-normal">{t('optional')}</span>
                      </label>
                      <DatePicker
                        name={`${prefix}arrivedOn`}
                        disableFuture
                        defaultValue={
                          typedLeg(`${prefix}arrivedOn`) ?? existing?.arrivedOn?.slice(0, 10)
                        }
                      />
                    </div>
                  </div>

                  <ShippingCostFields
                    namePrefix={prefix}
                    title={t('legCost', { leg: leg.label })}
                    orderedPieces={orderedPieces}
                    defaults={legCostDefaults(prefix, existing, leg.sequence)}
                  />
                </div>
              );
            })}

            {/* What finishing does, said before the click: the cycle moves as
                far as its dates allow, and receiving is on the cycle page. */}
            <p className="text-sm text-muted-foreground">{t('finishHint')}</p>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={isStep3Loading || isFinishing}
                className="main-button inline-flex items-center justify-center gap-2 bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isStep3Loading && <Loader2 className="h-4 w-4 animate-spin" />}
                {t('finish')}
              </button>
            </div>
          </ValidatedForm>
        )}
        </Step>
      </div>
      </div>
    </div>
  );
}

/** One of the page's three cards: saved, being filled in, or waiting for the one above. */
function Step({
  idx,
  current,
  title,
  waits,
  children,
}: {
  idx: number;
  current: number;
  title: string;
  /** What this step will ask, said while it waits. */
  waits: string;
  children: ReactNode;
}) {
  const t = useTranslations('wizard');
  const state = idx < current ? 'saved' : idx === current ? 'open' : 'waiting';
  return (
    <section
      id={stepId(idx)}
      data-testid={`wizard-step-${idx + 1}`}
      data-state={state}
      aria-labelledby={`wizard-step-${idx + 1}-title`}
      className="scroll-mt-20 rounded-xl border border-border bg-card p-4 sm:p-6"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id={`wizard-step-${idx + 1}-title`} className={cn('flex items-center gap-2.5 text-lg font-semibold', state === 'waiting' ? 'text-muted-foreground' : 'text-foreground')}>
          <span
            aria-hidden="true"
            className={cn(
              'grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold',
              state === 'saved' ? 'bg-success/12 text-success' : state === 'open' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
            )}
          >
            {state === 'saved' ? <Check className="size-4" /> : idx + 1}
          </span>
          {title}
        </h2>
        {state === 'saved' && (
          <span className="rounded-full bg-success/12 px-2.5 py-0.5 text-xs font-medium text-success">{t('saved')}</span>
        )}
      </div>
      {state === 'waiting' ? (
        <p className="mt-2 text-sm text-muted-foreground">{waits}</p>
      ) : (
        <div className="mt-5">{children}</div>
      )}
    </section>
  );
}
