import type { TerminalAdapter } from '../types';

/**
 * Demo terminal. It never reads a card: after a short "tap" delay it returns the outcome
 * the operator picked. `certified` is false so the UI always shows the demo warning.
 */
export function createFakeTerminal(): TerminalAdapter {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let rejectFn: ((r: { result: 'cancelled' }) => void) | null = null;
  return {
    id: 'fake',
    certified: false,
    async isSupported() {
      return { nfc: true, reason: 'not_certified' };
    },
    collect(i, opts) {
      return new Promise((resolve) => {
        rejectFn = resolve;
        const outcome = opts?.simulate ?? 'approved';
        timer = setTimeout(() => {
          rejectFn = null;
          resolve(outcome === 'approved' ? { result: 'approved', ref: `fake-tap-${i.attemptId}` } : { result: outcome });
        }, outcome === 'timeout' ? 4000 : 1800);
      });
    },
    cancel() {
      if (timer) clearTimeout(timer);
      rejectFn?.({ result: 'cancelled' });
      rejectFn = null;
    },
  };
}
