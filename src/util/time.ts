/** Resolves after `ms` milliseconds. */
export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The time until which to keep trying, as a `Date.now()` value. `0` means no limit, like in
 * Playwright, and returns `Infinity`.
 */
export function deadlineFor(timeout: number): number {
  return timeout === 0 ? Infinity : Date.now() + timeout;
}

/**
 * Resolves with `fallback` if `promise` hasn't settled after `ms` milliseconds. `Infinity`
 * means no limit.
 */
export function within<T, F>(promise: Promise<T>, ms: number, fallback: F): Promise<T | F> {
  // setTimeout() fires at once for Infinity.
  if (ms === Infinity) return promise;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<F>((resolve) => {
    timer = setTimeout(() => resolve(fallback), Math.max(0, ms));
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
