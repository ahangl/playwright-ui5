/* eslint-disable @typescript-eslint/no-explicit-any -- UI5 objects in the browser are untyped. */
import type { Frame } from "@playwright/test";

/** Resolves after `ms` milliseconds. */
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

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

/** What a probe found in the current document of a frame. */
export interface ProbeResult {
  ui5: boolean;
  ushell: boolean;
  bridge: boolean;
}

// An evaluate in a document that the frame is leaving can hang. Giving up lets the caller probe
// the next document and keep its deadline.
const PROBE_TIMEOUT_MS = 2_000;

const NOT_READY: ProbeResult = { ui5: false, ushell: false, bridge: false };

/**
 * Checks for UI5 and the bridge in the frame's current document. Errors (the frame navigated or
 * isn't ready yet), a detached frame, and a probe that takes too long count as "not loaded yet".
 */
export async function probe(frame: Frame): Promise<ProbeResult> {
  if (frame.isDetached()) return NOT_READY;
  const evaluation = frame
    .evaluate(() => {
      const w = window as any;
      const ui5 = !!(w.sap && w.sap.ui && typeof w.sap.ui.require === "function");
      return { ui5, ushell: ui5 && !!(w.sap.ushell && w.sap.ushell.Container), bridge: !!w.__pwui5 };
    })
    .catch(() => NOT_READY);
  return within(evaluation, PROBE_TIMEOUT_MS, NOT_READY);
}
