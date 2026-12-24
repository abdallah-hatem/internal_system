import { useRef, useState } from 'react';
import { useApiError } from '@/lib/api-error';

/**
 * Sending what a pop-up holds, once: a second press or Enter while it is on
 * its way does nothing, and a refusal is said in the pop-up — which stays open
 * with everything typed — rather than in a toast over it. `work` closes the
 * pop-up itself when it is done.
 */
export function useDialogSend(failed: string) {
  const apiError = useApiError();
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  // Set at once: `pending` only disables the button after a re-render.
  const running = useRef(false);

  const send = async (work: () => Promise<unknown>) => {
    if (running.current) return;
    running.current = true;
    setPending(true);
    setRefusal(null);
    try {
      await work();
    } catch (err) {
      setRefusal(apiError(err, failed));
      running.current = false;
      setPending(false);
    }
  };

  return { pending, refusal, setRefusal, send };
}
