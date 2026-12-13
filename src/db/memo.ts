/** Where a started-but-not-finished (or finished) piece of setup is remembered. */
export type Slot<T> = { current?: Promise<T> };

/**
 * Runs `start` once and hands every caller the same promise, so setup is not repeated. A setup that fails is forgotten,
 * so the next caller tries again instead of getting the same failure for the rest of the server process.
 */
export function rememberUnlessItFails<T>(slot: Slot<T>, start: () => Promise<T>): Promise<T> {
  if (slot.current) return slot.current;
  const attempt = start();
  slot.current = attempt;
  attempt.catch(() => {
    if (slot.current === attempt) slot.current = undefined;
  });
  return attempt;
}
