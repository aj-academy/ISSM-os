/**
 * Per-item auto-dismiss for temporary Admissions notification arrival popups.
 * Each notification keeps its own timer; later arrivals must not reset earlier ones.
 */

export const ADMISSIONS_NOTIFICATION_ARRIVAL_DISMISS_MS = 2000;

export type ArrivalDismissTimerMap = Map<string, ReturnType<typeof setTimeout>>;

/**
 * Start timers for newly appeared item ids and clear timers for removed ids.
 * Existing timers are left untouched so staggered arrivals dismiss independently.
 */
export function syncArrivalDismissTimers(options: {
  itemIds: readonly string[];
  timers: ArrivalDismissTimerMap;
  dismissMs: number;
  onDismiss: (id: string) => void;
  schedule?: typeof setTimeout;
  cancel?: typeof clearTimeout;
}): void {
  const schedule = options.schedule ?? setTimeout;
  const cancel = options.cancel ?? clearTimeout;
  const present = new Set(options.itemIds);

  for (const [id, timer] of options.timers) {
    if (!present.has(id)) {
      cancel(timer);
      options.timers.delete(id);
    }
  }

  if (options.dismissMs <= 0) return;

  for (const id of options.itemIds) {
    if (options.timers.has(id)) continue;
    const timer = schedule(() => {
      options.timers.delete(id);
      options.onDismiss(id);
    }, options.dismissMs);
    options.timers.set(id, timer);
  }
}

export function clearArrivalDismissTimers(
  timers: ArrivalDismissTimerMap,
  cancel: typeof clearTimeout = clearTimeout,
): void {
  for (const timer of timers.values()) cancel(timer);
  timers.clear();
}
