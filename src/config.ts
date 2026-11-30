/** Options of the `ui5` and `fe` fixtures (`use: { ui5Options }`). Every option has a default. */
export interface UI5Options {
  /**
   * Maximum time in ms to wait for UI5 to become idle (pending requests, timeouts, rendering)
   * and for controls matched by a selector to appear. `0` means no limit, like in Playwright (the test
   * timeout still applies). Default: `15000`.
   */
  waitForUI5Timeout?: number;
  /**
   * Which frame hosts the UI5 application:
   * - `"auto"` (default): the SAP Build Work Zone / launchpad application iframe if there is one,
   *   otherwise any visible child frame running UI5, otherwise the main frame.
   * - `"main"`: always the top-level frame (standalone apps, launchpad without iframes).
   * - any other string: CSS selector of the `<iframe>` that hosts the app.
   */
  appFrame?: "auto" | "main" | (string & {});
  /**
   * Timeout in ms for a single Fiori elements test library (OPA) statement. `0` means no limit.
   * Default: `30000`.
   */
  feTimeout?: number;
  /**
   * Whether a Fiori elements `Given` / `When` statement waits until UI5 is idle after its last
   * action (like a `ui5` call does before it acts), so the next step sees the result. `Then`
   * statements never wait afterwards. `fe.init(pages, { waitAfter })` overrides it. Default: `true`.
   */
  feWaitAfter?: boolean;
  /**
   * CSS selector used by `appFrame: "auto"` to detect the launchpad application iframe.
   * Default: {@link DEFAULT_LAUNCHPAD_IFRAME_SELECTOR}.
   */
  launchpadIframeSelector?: string;
  /**
   * Requests (XHR and fetch) whose URL matches one of these patterns are not waited for, for example
   * long polling or push channels that never finish. Strings are regular expression sources (like
   * wdi5's `ignoreAutoWaitUrls`). Default: `[]`.
   *
   * Requests opened before the library first talks to a frame are still waited for until they
   * finish. Ignoring `fetch` requests needs the `ui5` fixture (it saves the browser's own `fetch`).
   */
  ignoreAutoWaitUrls?: Array<string | RegExp>;
}

/** {@link UI5Options} with the defaults filled in. */
export type ResolvedUI5Options = Required<UI5Options>;

/** Default of {@link UI5Options.launchpadIframeSelector}: the application iframes of SAP launchpads. */
export const DEFAULT_LAUNCHPAD_IFRAME_SELECTOR = [
  'iframe[data-sap-ushell-active="true"]',
  "iframe.sapUShellApplicationContainer",
  'iframe[id^="application-"]'
].join(", ");

/**
 * The timeout for finding the app frame and loading UI5 and the bridge in it during `goTo`: the
 * `goTo` timeout, but never stricter than `waitForUI5Timeout`. `0` means no limit.
 */
export function loadTimeout(timeout: number | undefined, waitForUI5Timeout: number): number {
  if (waitForUI5Timeout === 0 || timeout === undefined) return waitForUI5Timeout;
  if (timeout === 0) return 0;
  return Math.max(timeout, waitForUI5Timeout);
}

/** Fills in the defaults of all options that aren't set. */
export function resolveOptions(options: UI5Options = {}): ResolvedUI5Options {
  return {
    waitForUI5Timeout: options.waitForUI5Timeout ?? 15_000,
    appFrame: options.appFrame ?? "auto",
    feTimeout: options.feTimeout ?? 30_000,
    feWaitAfter: options.feWaitAfter ?? true,
    launchpadIframeSelector: options.launchpadIframeSelector ?? DEFAULT_LAUNCHPAD_IFRAME_SELECTOR,
    ignoreAutoWaitUrls: options.ignoreAutoWaitUrls ?? []
  };
}
