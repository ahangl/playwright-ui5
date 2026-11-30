import { test, expect } from "@playwright/test";
import { DEFAULT_LAUNCHPAD_IFRAME_SELECTOR, loadTimeout, resolveOptions } from "../../src/config";

test.describe("resolveOptions()", () => {
  test("fills in all defaults", () => {
    expect(resolveOptions()).toEqual({
      waitForUI5Timeout: 15_000,
      appFrame: "auto",
      feTimeout: 30_000,
      feWaitAfter: true,
      launchpadIframeSelector: DEFAULT_LAUNCHPAD_IFRAME_SELECTOR,
      ignoreAutoWaitUrls: []
    });
  });

  test("keeps the options that are set", () => {
    const options = {
      waitForUI5Timeout: 5_000,
      appFrame: "#app",
      feTimeout: 10_000,
      feWaitAfter: false,
      launchpadIframeSelector: "iframe.app",
      ignoreAutoWaitUrls: [/longpoll/, "push"]
    };
    expect(resolveOptions(options)).toEqual(options);
  });

  test("keeps 0 (no limit) and false instead of the defaults", () => {
    const resolved = resolveOptions({ waitForUI5Timeout: 0, feTimeout: 0, feWaitAfter: false });
    expect(resolved.waitForUI5Timeout).toBe(0);
    expect(resolved.feTimeout).toBe(0);
    expect(resolved.feWaitAfter).toBe(false);
  });
});

test.describe("loadTimeout()", () => {
  test("uses waitForUI5Timeout without a goTo timeout", () => {
    expect(loadTimeout(undefined, 15_000)).toBe(15_000);
  });

  test("uses a larger goTo timeout", () => {
    expect(loadTimeout(60_000, 15_000)).toBe(60_000);
  });

  test("never goes below waitForUI5Timeout", () => {
    expect(loadTimeout(5_000, 15_000)).toBe(15_000);
  });

  test("keeps 0 (no limit) from either side", () => {
    expect(loadTimeout(0, 15_000)).toBe(0);
    expect(loadTimeout(5_000, 0)).toBe(0);
    expect(loadTimeout(undefined, 0)).toBe(0);
  });
});
