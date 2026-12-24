/**
 * localStorage (this device) and sessionStorage (this tab) that never throw.
 * A browser may block them, or have no room left: a page must work all the
 * same, and an order that was just placed must never read as failed because of
 * it. What could not be written is kept in memory until the page is closed.
 */
type Area = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function safe(area: () => Storage): Area {
  const unwritten = new Map<string, string>();
  return {
    getItem(key) {
      try {
        return unwritten.get(key) ?? area().getItem(key);
      } catch {
        return null;
      }
    },
    setItem(key, value) {
      // On the server memory is shared by every visitor: nothing is ever kept there.
      if (typeof window === 'undefined') return;
      try {
        area().setItem(key, value);
        unwritten.delete(key);
      } catch {
        unwritten.set(key, value);
      }
    },
    removeItem(key) {
      unwritten.delete(key);
      try {
        area().removeItem(key);
      } catch {
        // Blocked: nothing was kept there.
      }
    },
  };
}

export const deviceStorage = safe(() => window.localStorage);
export const tabStorage = safe(() => window.sessionStorage);

/** What was stored under `key`, or null for nothing and for rubbish. */
export function readJson(area: Area, key: string): unknown {
  try {
    return JSON.parse(area.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
