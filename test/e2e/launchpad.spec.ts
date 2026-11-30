import { test, expect } from "@ahangl/playwright-ui5";
import type { Page } from "@playwright/test";
import type Button from "sap/m/Button";
import { BOOK_PAGES as pages, GO_BUTTON, errorOf } from "./helpers";

/**
 * Delays UI5 bootstrapping inside the app iframe, so its document is loaded long before UI5 runs in
 * it. The top window loads the same sap-ui-core.js first, and the iframe would get it from the
 * memory cache without a request. So the iframe's index.html loads it under a URL of its own.
 * Returns whether the delay happened.
 */
async function slowUI5InIframes(page: Page, delayMs: number): Promise<() => boolean> {
  let delayed = false;
  await page.route("**/index.html", async (route) => {
    const request = route.request();
    if (request.resourceType() !== "document" || !request.frame().parentFrame()) return route.continue();
    const response = await route.fetch();
    const body = (await response.text()).replace("/sap-ui-core.js", "/sap-ui-core.js?in-iframe");
    await route.fulfill({ response, body });
  });
  // A regex: `?` has a special meaning in URL globs.
  await page.route(/\/sap-ui-core\.js\?in-iframe$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    delayed = true;
    await route.continue();
  });
  return () => delayed;
}

/**
 * Delays the document of the app iframe, so the iframe exists (on its initial `about:blank`
 * document) long before its real document commits. A slow `ui5appruntime.html` does the same
 * in SAP Build Work Zone.
 */
async function slowAppIframeDocument(page: Page, delayMs: number) {
  await page.route("**/index.html", async (route) => {
    const request = route.request();
    if (request.resourceType() === "document" && request.frame().parentFrame()) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
    await route.continue();
  });
}

/**
 * Opens a UI5 page in the app iframe first, which navigates to the app at the moment the
 * bridge assigns `window.__pwui5`. That's a navigation in the middle of the bridge injection.
 */
async function navigateAppIframeDuringInjection(page: Page) {
  const hop = `<!doctype html><html><head>
<script>
  Object.defineProperty(window, "__pwui5", {
    configurable: true,
    get: function () { return undefined; },
    set: function (bridge) {
      location.replace("/index.html");
      Object.defineProperty(window, "__pwui5", { value: bridge, writable: true, configurable: true });
    }
  });
</script>
<script id="sap-ui-bootstrap" src="https://ui5.sap.com/1.154.0/resources/sap-ui-core.js" data-sap-ui-async="true"></script>
</head><body></body></html>`;
  await page.route("**/test/launchpadHost.html", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace('"../index.html"', '"../hop.html"');
    await route.fulfill({ response, body });
  });
  await page.route("**/hop.html", (route) => route.fulfill({ contentType: "text/html", body: hop }));
}

test.describe("launchpad with apps in an iframe (like SAP Build Work Zone)", () => {
  test("finds UI5 when the app iframe is still on its initial document", async ({ page, ui5, fe }) => {
    await slowAppIframeDocument(page, 1_500);
    await ui5.goTo("/test/launchpadHost.html#Books-display");

    const { Then } = fe.init(pages);
    await Then.onTheMainPage.iSeeThisPage();
  });

  test("injects the bridge again when the app iframe navigates during the injection", async ({ page, ui5, fe }) => {
    await navigateAppIframeDuringInjection(page);
    await ui5.goTo("/test/launchpadHost.html#Books-display");

    const { Then } = fe.init(pages);
    await Then.onTheMainPage.iSeeThisPage();
    expect((await ui5.appFrame()).url()).toContain("/index.html");
  });

  test("finds the app iframe even when UI5 loads in it after the shell is idle", async ({ page, ui5, fe }) => {
    const wasDelayed = await slowUI5InIframes(page, 2_500);
    await ui5.goTo("/test/launchpadHost.html#Books-display");

    const frame = await ui5.appFrame();
    expect(wasDelayed()).toBe(true);
    expect(frame).not.toBe(page.mainFrame());
    expect(frame.url()).toContain("/index.html");

    const { Then } = fe.init(pages);
    await Then.onTheMainPage.iSeeThisPage();
    await Then.onTheMainPage.onTable().iCheckRows({}, 5);
  });

  test("re-detects the app frame when the app iframe appears after the home page", async ({ page, ui5 }) => {
    await ui5.goTo("/test/launchpadHost.html");
    await ui5.waitForUI5(); // launchpad home -> main frame
    expect(await ui5.appFrame()).toBe(page.mainFrame());

    await page.evaluate(() => (location.hash = "#Books-display"));
    const go = await ui5.control(GO_BUTTON);
    expect(go.frame).not.toBe(page.mainFrame());
    expect((await ui5.appFrame()).url()).toContain("/index.html");
  });
});

test.describe("Shell page objects", () => {
  const pagesWithShell = { ...pages, onTheShell: { Shell: {} } } as const;

  test("run in the top-level frame, the other page objects in the app iframe", async ({ ui5, fe }) => {
    await ui5.goTo("/test/launchpadHost.html#Books-display");
    const { When, Then } = fe.init(pagesWithShell, { timeout: 2_000 });
    await Then.onTheMainPage.iSeeThisPage();
    // The stand-in launchpad has no real shell header, so the statement fails - in the top-level frame.
    const error = await errorOf(When.onTheShell.iNavigateHome());
    expect(error?.message).toContain("Ran in the top-level frame");
  });

  test("navigate in the launchpad window of the FLP sandbox", async ({ page, ui5, fe }) => {
    await ui5.goTo("/test/flpSandbox.html#Books-display");
    const { When, Then } = fe.init(pagesWithShell);
    await Then.onTheMainPage.iSeeThisPage();
    await When.onTheShell.iNavigateHome();
    await expect.poll(() => new URL(page.url()).hash).toMatch(/^(#Shell-home)?$/);
  });
});

test.describe("waitForUI5Timeout with UI5 that loads late in the app iframe", () => {
  test.use({ ui5Options: { waitForUI5Timeout: 4_000 } });

  test("gives the bridge injection its own time after UI5 is found", async ({ page, ui5 }) => {
    // UI5 appears more than 2.5 s into the 4 s wait. Loading the bridge's test modules then
    // takes another 2 s, which only fits if the injection doesn't share the time already spent.
    await slowAppIframeDocument(page, 2_500);
    await page.route("**/sap/ui/test/RecordReplay.js", async (route) => {
      await new Promise((r) => setTimeout(r, 2_000));
      await route.continue();
    });
    await ui5.goTo("/test/launchpadHost.html#Books-display");
    expect((await ui5.appFrame()).url()).toContain("/index.html");
  });
});

test.describe("controls in the launchpad shell", () => {
  const USER_BUTTON = { controlType: "sap.m.Button", properties: { text: "User" } };

  test("ui5.shell finds controls in the top-level frame, ui5 in the app frame", async ({ page, ui5 }) => {
    await ui5.goTo("/test/launchpadHost.html#Books-display");
    const go = await ui5.control(GO_BUTTON);
    expect(go.frame).not.toBe(page.mainFrame());

    expect(await ui5.shell.control<Button>(USER_BUTTON).getText()).toBe("User");
    await expect(ui5.shell.control(USER_BUTTON)).toBeUI5Visible();
    expect(await ui5.shell.controlOrNull(GO_BUTTON, { timeout: 500 })).toBeNull();
    expect(await ui5.controlOrNull(USER_BUTTON, { timeout: 500 })).toBeNull();
  });
});

test.describe("navigating back to the launchpad home", () => {
  test("switches back to the top-level frame", async ({ page, ui5 }) => {
    await ui5.goTo("/test/launchpadHost.html#Books-display");
    const go = await ui5.control(GO_BUTTON);
    expect(go.frame).not.toBe(page.mainFrame());

    await ui5.goTo("#Shell-home");
    await expect.poll(async () => (await ui5.appFrame()) === ui5.shellFrame()).toBe(true);
  });
});

test.describe("launchpad with embedded apps (FLP sandbox)", () => {
  test("the launchpad home resolves to the top-level frame without waiting for an app", async ({ page, ui5 }) => {
    await ui5.goTo("/test/flpSandbox.html");
    const started = Date.now();
    await ui5.waitForUI5();
    expect(await ui5.appFrame()).toBe(page.mainFrame());
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  test("runs Fiori elements statements in the launchpad window", async ({ page, ui5, fe }) => {
    await ui5.goTo("/test/flpSandbox.html#Books-display");
    const { Then } = fe.init(pages);
    await Then.onTheMainPage.iSeeThisPage();
    await Then.onTheMainPage.onTable().iCheckRows({}, 5);
    expect(await ui5.appFrame()).toBe(page.mainFrame());
  });
});
