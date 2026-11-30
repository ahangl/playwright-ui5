/* eslint-disable @typescript-eslint/no-explicit-any -- UI5 controls inside exec() callbacks are untyped. */
import { test, expect, type UI5 } from "@ahangl/playwright-ui5";
import type { Page } from "@playwright/test";
import { BOOK_PAGES as pages, GO_BUTTON, ROW } from "./helpers";

const LATER_BUTTON = { controlType: "sap.m.Button", properties: { text: "Later" } };

/** Each scenario takes this long, longer than the short defaults below. */
const DELAY = 2_000;

/** Renames the Go button later. UI5 doesn't wait for a timer this long, so only a lookup that keeps trying finds it. */
async function renameGoButtonLater(ui5: UI5) {
  await ui5.control(GO_BUTTON).exec((go: any, delay: number) => setTimeout(() => go.setText("Later"), delay), DELAY);
}

/** Answers the OData requests late, so UI5 stays busy for that long. */
async function slowRequests(page: Page) {
  await page.route("**/odata/v4/catalog/$batch", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, DELAY));
    await route.continue();
  });
}

test.describe("timeout: 0 means no limit, like in Playwright", () => {
  // Short defaults: a call that still applied a limit would fail.
  test.use({ ui5Options: { waitForUI5Timeout: 1_000, feTimeout: 1_000 } });

  test.beforeEach(async ({ ui5 }) => {
    // The short defaults are for the calls under test, not for loading the app.
    await ui5.goTo("/index.html", { timeout: 15_000 });
  });

  test("a control lookup keeps trying", async ({ ui5 }) => {
    await renameGoButtonLater(ui5);
    expect(await ui5.control(LATER_BUTTON, { timeout: 0 }).getText()).toBe("Later");
  });

  test("calls on a control looked up with timeout 0 work", async ({ ui5 }) => {
    const go = await ui5.control(GO_BUTTON, { timeout: 0 });
    await go.press();
    expect(await go.getText()).toBe("Go");
    expect(await go.exec((control: any) => control.getEnabled())).toBe(true);
  });

  test("waitForUI5() waits for a slow request", async ({ ui5, page }) => {
    await slowRequests(page);
    await ui5.press(GO_BUTTON);
    const started = Date.now();
    await ui5.waitForUI5({ timeout: 0 });
    expect(Date.now() - started).toBeGreaterThan(DELAY / 2);
  });

  test("UI5 matchers keep retrying", async ({ ui5 }) => {
    const go = await ui5.control(GO_BUTTON);
    await renameGoButtonLater(ui5);
    await expect(go).toHaveUI5Text("Later", { timeout: 0 });
  });

  test("Fiori elements statements wait longer than a second", async ({ ui5, page, fe }) => {
    const { When, Then } = fe.init(pages, { timeout: 0, waitAfter: false });
    await slowRequests(page);
    await When.onTheMainPage.onFilterBar().iChangeFilterField("Author", "Edgar Allan Poe").and.iExecuteSearch();
    // OPA waits for the slow search request before it checks: longer than the old minimum of 1 s.
    await Then.onTheMainPage.onTable().iCheckRows({}, 2);
    expect(await ui5.controls(ROW)).toHaveLength(2);
  });
});

test.describe("waitForUI5Timeout: 0", () => {
  test.use({ ui5Options: { waitForUI5Timeout: 0 } });

  test("finds the app frame and runs calls without a limit", async ({ ui5, page }) => {
    await page.goto("/test/iframe.html");
    expect(await ui5.appFrame()).not.toBe(page.mainFrame());
    await ui5.press(GO_BUTTON);
    expect(await ui5.control(GO_BUTTON).getText()).toBe("Go");
  });
});

test.describe("waitForUI5Timeout limits the bridge injection", () => {
  test.use({ ui5Options: { waitForUI5Timeout: 3_000 } });

  test("fails with a clear error when the bridge never gets ready", async ({ page, ui5 }) => {
    test.setTimeout(30_000);
    // Never answered, so the bridge's `ready` never resolves, like in an app whose UI5 never
    // finishes starting.
    await page.route("**/sap/ui/test/RecordReplay.js", () => undefined);
    const started = Date.now();
    await expect(ui5.goTo("/index.html")).rejects.toThrow(/the bridge in frame '.*' wasn't ready within 3000ms/);
    expect(Date.now() - started).toBeLessThan(15_000);
  });
});

test.describe("goTo() with a timeout larger than waitForUI5Timeout", () => {
  test.use({ ui5Options: { waitForUI5Timeout: 1_000 } });

  test("also uses it to load the app and inject the bridge", async ({ page, ui5 }) => {
    // The bridge gets ready only after 2.5 s, much later than waitForUI5Timeout allows.
    await page.route("**/sap/ui/test/RecordReplay.js", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2_500));
      await route.continue();
    });
    await ui5.goTo("/index.html", { timeout: 15_000 });
    expect(await ui5.control(GO_BUTTON).getText()).toBe("Go");
  });
});
