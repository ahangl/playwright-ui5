/* eslint-disable @typescript-eslint/no-explicit-any -- UI5 objects in the browser are untyped. */
import type { Frame, Page } from "@playwright/test";
import type { ResolvedUI5Options } from "../config";
import { callBridge, ensureBridge } from "../bridge/inject";
import { cleanStack } from "../util/stack";
import { deadlineFor, sleep } from "../util/time";
import { probe } from "./probe";

const POLL_INTERVAL_MS = 250;

async function isVisibleFrame(frame: Frame): Promise<boolean> {
  try {
    const element = await frame.frameElement();
    return await element.isVisible();
  } catch {
    return false;
  }
}

/**
 * The visible launchpad application iframe, if any - also while UI5 is still loading inside it
 * (the caller waits for UI5 in it). Falling back to the shell frame at that moment would run
 * everything in the wrong window.
 */
async function findLaunchpadAppFrame(page: Page, selector: string): Promise<Frame | undefined> {
  const iframes = page.locator(selector);
  const count = await iframes.count();
  for (let i = 0; i < count; i++) {
    const handle = await iframes
      .nth(i)
      .elementHandle()
      .catch(() => null);
    if (!handle || !(await handle.isVisible().catch(() => false))) continue;
    const frame = await handle.contentFrame();
    if (frame && !frame.isDetached()) return frame;
  }
  return undefined;
}

/** Generic fallback for custom hosts: a visible child frame that already runs UI5. */
async function findChildUI5Frame(page: Page): Promise<Frame | undefined> {
  const main = page.mainFrame();
  for (const frame of page.frames()) {
    if (frame === main || frame.isDetached()) continue;
    if ((await probe(frame)).ui5 && (await isVisibleFrame(frame))) return frame;
  }
  return undefined;
}

interface ShellState {
  /** Whether the launchpad's AppLifeCycle service answered. */
  known: boolean;
  hash: string;
  /** The current app runs in the launchpad window itself. */
  embedded?: boolean;
  /** The launchpad home page is shown (or no app yet). */
  home?: boolean;
  /** `applicationType` of the current app, for example, `"UI5"` or `"URL"`. */
  type?: string;
}

/** Asks the launchpad (sap.ushell AppLifeCycle) in the main frame where the current app runs. */
async function readShellState(main: Frame): Promise<ShellState> {
  try {
    return await main.evaluate(async () => {
      const win = window as any;
      const hash = location.hash;
      const container = win.sap && win.sap.ushell && win.sap.ushell.Container;
      if (!container || typeof container.getServiceAsync !== "function") return { known: false, hash };
      try {
        const service: any = await Promise.race([
          container.getServiceAsync("AppLifeCycle"),
          new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 2000))
        ]);
        const app =
          service && typeof service.getCurrentApplication === "function" ? service.getCurrentApplication() : undefined;
        return {
          known: true,
          hash,
          embedded: !!(app && app.componentInstance && !app.homePage),
          home: !app || !!app.homePage,
          type: app ? String(app.applicationType) : undefined
        };
      } catch {
        return { known: false, hash };
      }
    });
  } catch {
    return { known: false, hash: "" };
  }
}

const isHomeHash = (hash: string) => hash === "" || hash === "#" || /^#Shell-home(?:$|[?&/])/.test(hash);

/** Finds the frame that runs the UI5 application under test. */
export async function resolveAppFrame(page: Page, options: ResolvedUI5Options): Promise<Frame> {
  const timeout = options.waitForUI5Timeout;

  if (options.appFrame === "main") return page.mainFrame();

  if (options.appFrame !== "auto") {
    const handle = await page.locator(options.appFrame).first().elementHandle({ timeout });
    const frame = await handle?.contentFrame();
    if (!frame) throw cleanStack(new Error(`playwright-ui5: '${options.appFrame}' is not an iframe`));
    return frame;
  }

  const deadline = deadlineFor(timeout);
  let shellSettled = false;
  let lastMainProbe: { ui5: boolean; ushell: boolean };
  let lastShellState: ShellState | undefined;
  for (;;) {
    const launchpadFrame = await findLaunchpadAppFrame(page, options.launchpadIframeSelector);
    if (launchpadFrame) return launchpadFrame;
    const childFrame = await findChildUI5Frame(page);
    if (childFrame) return childFrame;

    const main = page.mainFrame();
    lastMainProbe = await probe(main);
    if (lastMainProbe.ui5 && !lastMainProbe.ushell) return main; // standalone app
    if (lastMainProbe.ui5 && lastMainProbe.ushell) {
      lastShellState = await readShellState(main);
      if (lastShellState.known) {
        if (lastShellState.embedded) return main; // app runs in the launchpad window
        if (lastShellState.home && isHomeHash(lastShellState.hash)) return main; // launchpad home page
        // app opens in an iframe or is still starting: keep looking
      } else {
        // Launchpad without AppLifeCycle info: let the shell settle once, then decide.
        if (shellSettled) return main;
        await ensureBridge(main, timeout);
        await callBridge(main, "waitForUI5", [timeout], timeout).catch(() => undefined);
        shellSettled = true;
        continue;
      }
    }
    if (Date.now() > deadline) {
      const iframes = await page
        .locator(options.launchpadIframeSelector)
        .count()
        .catch(() => 0);
      const shellInfo = lastShellState?.known
        ? `launchpad reports app type=${lastShellState.type ?? "none"}, embedded=${lastShellState.embedded}, home=${lastShellState.home}`
        : "launchpad state unknown";
      throw cleanStack(
        new Error(
          `playwright-ui5: no frame running the UI5 app found on '${page.url()}' within ${timeout}ms ` +
            `(launchpad app iframes: ${iframes}; main frame: ui5=${lastMainProbe.ui5}, ushell=${lastMainProbe.ushell}; ${shellInfo}). ` +
            `If the app runs in an iframe, set ui5Options.appFrame to a CSS selector of that iframe.`
        )
      );
    }
    await sleep(POLL_INTERVAL_MS);
  }
}

/** Whether a previously resolved app frame is still usable. */
export async function isAppFrameStillValid(page: Page, frame: Frame, options: ResolvedUI5Options): Promise<boolean> {
  if (frame.isDetached()) return false;
  const main = page.mainFrame();
  if (frame !== main && !(await isVisibleFrame(frame))) return false;
  const found = await probe(frame);
  if (!found.ui5) return false;
  if (frame === main && options.appFrame === "auto" && found.ushell) {
    // The launchpad frame was chosen (home page / embedded app). Still right only if no app iframe
    // has opened meanwhile and the launchpad still shows its home page or an embedded app - for example
    // after navigating to an intent, the app iframe may not even exist yet.
    if (await findLaunchpadAppFrame(page, options.launchpadIframeSelector)) return false;
    const shell = await readShellState(main);
    if (shell.known && !shell.embedded && !(shell.home && isHomeHash(shell.hash))) return false;
  }
  return true;
}
