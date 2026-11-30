/* eslint-disable @typescript-eslint/no-explicit-any -- UI5 objects in the browser are untyped. */
import type { Frame } from "@playwright/test";
import { within } from "../util/time";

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
      const win = window as any;
      const ui5 = !!(win.sap && win.sap.ui && typeof win.sap.ui.require === "function");
      return { ui5, ushell: ui5 && !!(win.sap.ushell && win.sap.ushell.Container), bridge: !!win.__pwui5 };
    })
    .catch(() => NOT_READY);
  return within(evaluation, PROBE_TIMEOUT_MS, NOT_READY);
}
