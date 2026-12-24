/**
 * Bringing something on a phone to where it can be read: under what is fixed at the top of the screen, and above what covers
 * its foot, which is the checkout's bar or the keyboard over it.
 */
function clear() {
  const tops = [...document.querySelectorAll('.hd, .checkout-top')].map((el) => el.getBoundingClientRect().bottom);
  const bar = document.querySelector('.checkout-action');
  const screen = window.visualViewport;
  return {
    top: Math.max(0, ...tops),
    bottom: Math.min(
      window.innerHeight,
      screen ? screen.offsetTop + screen.height : Infinity,
      // On a wide screen the bar is not a box of its own.
      bar?.getClientRects().length ? bar.getBoundingClientRect().top : Infinity,
    ),
  };
}

const GAP = 8;
const scroll = (by: number) => {
  if (Math.abs(by) >= 1) window.scrollBy({ top: by, behavior: 'instant' });
};

/** Puts the top of `el` right under what is fixed there. */
export function underHeader(el: Element): void {
  scroll(el.getBoundingClientRect().top - clear().top - GAP);
}

/** Scrolls no more than it takes to show all of `el`; when it is taller than the room there is, its `keep` end is shown. */
export function reveal(el: Element, keep: 'top' | 'bottom'): void {
  const room = clear();
  const box = el.getBoundingClientRect();
  const above = box.top - room.top;
  const below = box.bottom - room.bottom;
  if (above >= 0 && below <= 0) return;
  if (box.height + GAP > room.bottom - room.top) return scroll(keep === 'top' ? above : below);
  scroll(above < 0 ? Math.max(above - GAP, below) : Math.min(below + GAP, above));
}

/** Focuses a field and shows it with the message under it. */
export function bring(id: string): void {
  const el = document.getElementById(id);
  if (!el) return;
  el.focus({ preventScroll: true });
  const show = () => reveal(el.closest('.fld') ?? el, 'bottom');
  show();
  // The keyboard opens a moment later, over the message.
  const screen = window.visualViewport;
  screen?.addEventListener('resize', show, { once: true });
  setTimeout(() => screen?.removeEventListener('resize', show), 1000);
}
