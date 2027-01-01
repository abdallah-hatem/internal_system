'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { bring } from './in-view';

/** The heading that says which step this is. */
export const STEP_TITLE = 'co-step';

/** Under this name each history entry holds the steps opened up to it, the last being its own. */
const TRAIL = 'sfCheckout';

function trailHere(): number[] | null {
  const trail: unknown = window.history.state?.[TRAIL];
  return Array.isArray(trail) && trail.length > 0 && trail.every((s) => s === 0 || s === 1 || s === 2) ? trail : null;
}

/**
 * The phone's checkout steps as stops of the Back button (owner 2026-12-24). It is one page at one address; every way of
 * moving goes to a stop that is already there when there is one, so stops never pile up and Back always leads out.
 *
 * `furthest` is the last step the details allow. `refuse` says what is wrong with them and answers where to look.
 */
export function useCheckoutSteps(first: number, furthest: () => number, refuse: () => string | null) {
  const [step, setStep] = useState(first);
  const [looking, setLooking] = useState<{ at: string } | null>(null);
  const trail = useRef([first]);
  const page = useRef('');
  /** Until when a jump in the history is on its way: a second tap must not jump again. */
  const jumping = useRef(0);
  const arriveAt = useRef(STEP_TITLE);

  const look = (at: string) => setLooking({ at });
  useEffect(() => {
    if (!looking) return;
    const { at } = looking;
    if (at === STEP_TITLE) document.getElementById(STEP_TITLE)?.focus({ preventScroll: true });
    else bring(at);
    // Again after the browser has put back the scroll of the stop it went to.
    const frame = requestAnimationFrame(() => (at === STEP_TITLE ? window.scrollTo(0, 0) : bring(at)));
    return () => cancelAnimationFrame(frame);
  }, [looking]);

  function jump(by: number) {
    if (Date.now() < jumping.current) return;
    jumping.current = Date.now() + 400;
    window.history.go(by);
  }

  /** The stop this entry was left at, or the nearest one behind it that the details allow. */
  function settle(there: number[], far: number, quiet: boolean) {
    const last = there.length - 1;
    const allowed = there.findLastIndex((s) => s <= far);
    const refused = allowed < last;
    const to = allowed < 0 ? far : there[allowed]!;
    if (refused && !quiet) {
      const at = refuse() ?? STEP_TITLE;
      // Looked at on the stop they are sent back to: looked at before, the browser scrolls away from it on the way.
      if (to !== step || allowed >= 0) arriveAt.current = at;
      else look(at);
    }
    if (refused && allowed >= 0) return jump(allowed - last);
    trail.current = refused ? [to] : there;
    if (refused || !trailHere()) window.history.replaceState({ ...window.history.state, [TRAIL]: trail.current }, '');
    setStep(to);
    if (!quiet && (to !== step || arriveAt.current !== STEP_TITLE)) look(arriveAt.current);
    arriveAt.current = STEP_TITLE;
  }

  const onPop = useEffectEvent(() => {
    // On its way out of the checkout.
    if (window.location.pathname !== page.current) return;
    jumping.current = 0;
    settle(trailHere() ?? [first], furthest(), false);
  });
  useEffect(() => {
    const listen = () => onPop();
    window.addEventListener('popstate', listen);
    return () => window.removeEventListener('popstate', listen);
  }, []);

  // Reading the page's data again (router.refresh) writes this entry anew, without its steps.
  useEffect(() => {
    if (page.current === window.location.pathname && !trailHere()) window.history.replaceState({ ...window.history.state, [TRAIL]: trail.current }, '');
  });

  return {
    step,
    look,
    /** Once, when what was typed is back: a refresh stays on its step. */
    begin(start: number, far: number) {
      page.current = window.location.pathname;
      if (Date.now() >= jumping.current) settle(trailHere() ?? [start], far, true);
    },
    move(to: number, at = STEP_TITLE) {
      if (Date.now() < jumping.current) return;
      const last = trail.current.length - 1;
      const there = trail.current.lastIndexOf(to);
      if (there === last) return look(at);
      if (there >= 0) {
        arriveAt.current = at;
        return jump(there - last);
      }
      trail.current = [...trail.current, to];
      window.history.pushState({ [TRAIL]: trail.current }, '');
      setStep(to);
      look(at);
    },
    /** The same as the phone's Back. False on the first stop: there is none before it. */
    back(): boolean {
      if (trail.current.length < 2) return false;
      jump(-1);
      return true;
    },
    /** To the first stop, and from there `then`: Back from the next page leads to one checkout page, not to three. */
    rewind(then?: () => void) {
      const behind = window.location.pathname === page.current ? (trailHere()?.length ?? 1) - 1 : 0;
      if (!behind || !then) {
        if (behind) jump(-behind);
        return then?.();
      }
      const go = () => {
        clearTimeout(late);
        window.removeEventListener('popstate', go);
        then();
      };
      const late = setTimeout(go, 500);
      window.addEventListener('popstate', go);
      jump(-behind);
    },
  };
}
