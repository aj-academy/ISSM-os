/**
 * Runs `worker` over `items` with at most `concurrency` in flight.
 * Stops starting new items once `shouldStop` is true; started items always settle.
 * Returns the number of items started.
 */
export async function runBoundedPool<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
  shouldStop: () => boolean = () => false,
): Promise<number> {
  let next = 0;
  const lanes = Array.from({ length: Math.min(Math.max(1, concurrency), items.length) }, async () => {
    while (next < items.length && !shouldStop()) {
      const item = items[next]!;
      next += 1;
      await worker(item);
    }
  });
  await Promise.all(lanes);
  return next;
}

const DEFAULT_STUDENT_IMPORT_CONCURRENCY = 5;
const MAX_STUDENT_IMPORT_CONCURRENCY = 10;

/** Capped so a misconfigured value cannot flood Supabase Auth. */
export function studentImportConcurrency(
  raw: string | undefined = process.env.ISSM_STUDENT_IMPORT_CONCURRENCY,
): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_STUDENT_IMPORT_CONCURRENCY;
  return Math.min(parsed, MAX_STUDENT_IMPORT_CONCURRENCY);
}
