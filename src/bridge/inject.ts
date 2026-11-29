/* eslint-disable @typescript-eslint/no-explicit-any -- UI5 objects in the browser are untyped. */
import type { Frame, Page } from "@playwright/test";
import bridgeSource from "virtual:pwui5-bridge";
import { probe, sleep, within } from "../frame/probe";
import { cleanStack } from "../util/step";

/** Wire format of values returned by the browser bridge (see src/browser/bridge.ts). */
export type Serialized =
  | { t: "u" }
  | { t: "v"; v: unknown }
  | { t: "d"; v: string }
  | { t: "a"; v: Serialized[] }
  | { t: "c"; d: ControlDescriptor }
  | { t: "o"; h: string; className: string; methods: string[] };

export interface ControlDescriptor {
  id: string;
  className: string;
  domRefId: string | null;
  methods: string[];
}

const NOT_INJECTED = "__pwui5_not_injected__";

/** Settings applied to the bridge in every frame of a page (see `__pwui5.configure`). */
export interface BridgeConfig {
  ignoreAutoWaitUrls: Array<string | RegExp>;
}

const bridgeConfigs = new WeakMap<Page, BridgeConfig>();

/** Sets the bridge settings for all frames of the page (applied whenever the bridge is injected). */
export function setBridgeConfig(page: Page, config: BridgeConfig): void {
  bridgeConfigs.set(page, config);
}

function wireConfig(config: BridgeConfig) {
  return {
    ignoreAutoWaitUrls: config.ignoreAutoWaitUrls.map((p) =>
      p instanceof RegExp ? { source: p.source, flags: p.flags } : { source: p, flags: "" }
    )
  };
}

const UI5_POLL_INTERVAL_MS = 250;

const NAVIGATION_ERROR = /Execution context was destroyed|Cannot find context|navigated or closed/i;

function notFoundError(frame: Frame, timeout: number): Error {
  return cleanStack(new Error(`playwright-ui5: UI5 was not found in frame '${frame.url()}' within ${timeout}ms`));
}

/**
 * Waits until UI5 is loaded in the frame. Each probe runs in the frame's current document, so the
 * wait survives navigations, for example from an app iframe's initial `about:blank` document.
 */
async function waitForUI5Loaded(frame: Frame, deadline: number, timeout: number): Promise<void> {
  for (;;) {
    if ((await probe(frame)).ui5) return;
    if (frame.isDetached()) {
      throw cleanStack(new Error(`playwright-ui5: frame '${frame.url()}' was detached while waiting for UI5`));
    }
    if (Date.now() >= deadline) throw notFoundError(frame, timeout);
    await sleep(Math.min(UI5_POLL_INTERVAL_MS, deadline - Date.now()));
  }
}

const TIMED_OUT = Symbol("timed out");

function notReadyError(frame: Frame, timeout: number): Error {
  return cleanStack(new Error(`playwright-ui5: the bridge in frame '${frame.url()}' wasn't ready within ${timeout}ms`));
}

/**
 * Injects the bridge and waits until it's ready. Returns `false` if the frame navigated meanwhile.
 * Gets its own `timeout`, so UI5 that appears late doesn't cut the time for loading the bridge's
 * UI5 test modules.
 */
async function injectBridge(frame: Frame, timeout: number): Promise<boolean> {
  const deadline = timeout === 0 ? Infinity : Date.now() + timeout;
  const beforeDeadline = async <T>(evaluation: Promise<T>): Promise<T> => {
    const result = await within(evaluation, deadline - Date.now(), TIMED_OUT);
    if (result === TIMED_OUT) throw notReadyError(frame, timeout);
    return result;
  };
  try {
    // The bridge doesn't install itself in a document without UI5.
    await beforeDeadline(frame.evaluate(bridgeSource));
    const ready = await beforeDeadline(
      frame.evaluate(() => {
        const bridge = (window as any).__pwui5;
        return bridge ? bridge.ready.then(() => true) : false;
      })
    );
    if (!ready) return false;
    const config = bridgeConfigs.get(frame.page());
    if (config && config.ignoreAutoWaitUrls.length) {
      await beforeDeadline(frame.evaluate((c) => (window as any).__pwui5.configure(c), wireConfig(config)));
    }
    return true;
  } catch (e) {
    if (!frame.isDetached() && e instanceof Error && NAVIGATION_ERROR.test(e.message)) return false;
    throw e;
  }
}

/** Makes sure UI5 is loaded in the frame and the bridge is injected and ready. */
export async function ensureBridge(frame: Frame, timeout: number): Promise<void> {
  // 0 means no limit, like in Playwright.
  const deadline = timeout === 0 ? Infinity : Date.now() + timeout;
  for (;;) {
    const state = await probe(frame);
    if (state.bridge) return;
    if (!state.ui5) await waitForUI5Loaded(frame, deadline, timeout);
    if (await injectBridge(frame, timeout)) return;
    // The frame navigated during the injection: start over in its new document.
    if (Date.now() >= deadline) throw notFoundError(frame, timeout);
  }
}

/**
 * Calls `window.__pwui5.<method>(...args)` in the frame. Injects the bridge first if needed
 * (for example, after a reload).
 */
export async function callBridge<T>(frame: Frame, method: string, args: unknown[], timeout: number): Promise<T> {
  const invoke = () =>
    frame.evaluate(
      async ({ method, args, notInjected }) => {
        const bridge = (window as any).__pwui5;
        if (!bridge) return notInjected;
        const parts = method.split(".");
        let owner: any = bridge;
        for (const p of parts.slice(0, -1)) owner = owner[p];
        return owner[parts[parts.length - 1]](...args);
      },
      { method, args, notInjected: NOT_INJECTED }
    );
  try {
    let result = await invoke();
    if (result === NOT_INJECTED) {
      await ensureBridge(frame, timeout);
      result = await invoke();
    }
    return result as T;
  } catch (e) {
    throw toNodeError(e);
  }
}

/**
 * Errors raised in the browser come back with the browser's stack. Re-create them in Node so the
 * (async) stack leads to the user's test line, and drop Playwright's `frame.evaluate:` prefix.
 */
function toNodeError(e: unknown): unknown {
  if (!(e instanceof Error)) return e;
  const m = /^(?:frame|page)\.evaluate: (?:Error: )?([\s\S]*)$/.exec(e.message);
  if (!m) return cleanStack(e);
  const message = m[1].split(/\n\s+at /)[0].trim();
  return cleanStack(new Error(message));
}
