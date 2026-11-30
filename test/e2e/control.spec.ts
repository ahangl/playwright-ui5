/* eslint-disable @typescript-eslint/no-explicit-any -- UI5 controls inside exec() callbacks are untyped. */
import { test, expect, UI5, type RemoteControl, type UI5Selector } from "@ahangl/playwright-ui5";
import type Button from "sap/m/Button";
import { AUTHOR_FILTER, GO_BUTTON, ROW, TABLE, errorOf, expectErrorInSpecFile } from "./helpers";

/** Places a new sap.m.Input with the given value in the app and returns its selector. */
async function createInput(ui5: UI5, id: string, value: string): Promise<UI5Selector> {
  await ui5.exec(
    async (inputId: string, inputValue: string) => {
      const [Input] = await new Promise<any[]>((resolve) =>
        (window as any).sap.ui.require(["sap/m/Input"], (...modules: any[]) => resolve(modules))
      );
      new Input(inputId, { value: inputValue }).placeAt(document.body);
    },
    id,
    value
  );
  return { id };
}

test.describe("control API (standalone app)", () => {
  test.beforeEach(async ({ ui5 }) => {
    await ui5.goTo("/index.html");
  });

  test("waits for UI5 and reports the version", async ({ ui5 }) => {
    expect(await ui5.version()).toMatch(/^1\.\d+\.\d+/);
  });

  test("finds a control and calls typed methods", async ({ ui5 }) => {
    const go = await ui5.control<Button>(GO_BUTTON);
    expect(go.className).toBe("sap.m.Button");
    expect(await go.getText()).toBe("Go");
    expect(await go.getEnabled()).toBe(true);
    expect(await go.getProperty("type")).toBe("Emphasized");
  });

  test("supports RegExp in selectors", async ({ ui5 }) => {
    const go = await ui5.control({ controlType: "sap.m.Button", properties: { text: /^g/i } });
    expect(await go.getText()).toBe("Go");
  });

  test("supports the declarative RegExp notation of wdi5 and OPA", async ({ ui5 }) => {
    const selector = { controlType: "sap.m.Button", properties: { text: { regex: { source: "^g", flags: "i" } } } };
    expect(await ui5.control(selector, { timeout: 3_000 }).getText()).toBe("Go");
  });

  test("exposes a native Playwright locator", async ({ ui5 }) => {
    const go = await ui5.locator(GO_BUTTON);
    await expect(go).toBeVisible();
    await expect(go).toHaveText("Go");
  });

  test("enters text and presses buttons like OPA", async ({ ui5 }) => {
    expect(await ui5.controls(ROW)).toHaveLength(5);
    await ui5.enterText(AUTHOR_FILTER, "Edgar Allan Poe");
    await ui5.press(GO_BUTTON);
    await expect(ui5.controls(ROW)).toHaveUI5Count(2);
  });

  test("press({ native: true }) clicks the control's DOM element", async ({ ui5 }) => {
    await ui5.enterText(AUTHOR_FILTER, "Edgar Allan Poe");
    await ui5.control(GO_BUTTON).press({ native: true });
    await expect(ui5.controls(ROW)).toHaveUI5Count(2);
  });

  test("press({ native: true }) fails after the control's timeout if the element is covered", async ({ ui5, page }) => {
    await page.evaluate(() => {
      const overlay = document.createElement("div");
      overlay.style.cssText = "position: fixed; inset: 0; z-index: 100000";
      document.body.appendChild(overlay);
    });
    const started = Date.now();
    const error = await errorOf(ui5.control(GO_BUTTON, { timeout: 2_000 }).press({ native: true }));
    expect(error?.message).toMatch(/intercepts pointer events/);
    expect(Date.now() - started).toBeLessThan(10_000);
    expectErrorInSpecFile(error);
  });

  test("enterText() replaces the value", async ({ ui5 }) => {
    const input = await createInput(ui5, "scratch-input", "Raven");
    await ui5.enterText(input, "Poe");
    await expect(ui5.control(input)).toHaveUI5Property("value", "Poe");
  });

  test("enterText() with clearTextFirst: false appends", async ({ ui5 }) => {
    test.fail(
      true,
      "UI5's RecordReplay.interactWithControl() (1.154) doesn't pass clearTextFirst on to the EnterText action"
    );
    const input = await createInput(ui5, "scratch-input", "Ra");
    await ui5.enterText(input, "ven", { clearTextFirst: false });
    await expect(ui5.control(input)).toHaveUI5Property("value", "Raven", { timeout: 2_000 });
  });

  test("enterText() with mask: true hides the text in error messages", async ({ ui5 }) => {
    const fromChain = await errorOf(ui5.control(AUTHOR_FILTER).enterText("S3cret", { mask: true }).getNope());
    expect(fromChain?.message).toContain('.enterText("***", {"mask":true}).getNope() failed');
    expect(fromChain?.message).not.toContain("S3cret");

    const filter = await ui5.control(AUTHOR_FILTER);
    const fromControl = await errorOf(filter.enterText("S3cret", { mask: true }).getNope());
    expect(fromControl?.message).toContain('.enterText("***").getNope() failed');
    expect(fromControl?.message).not.toContain("S3cret");
  });

  test("returns controls as remote controls and other objects as remote objects", async ({ ui5 }) => {
    const rows = await ui5.controls(ROW);
    const first = rows[0];
    expect(await first.getBindingContextPath()).toBe("/Books(201)");

    const cells = (await first.getCells()) as RemoteControl[];
    expect(cells.length).toBeGreaterThan(2);

    const context = await first.getBindingContext();
    expect(context.className).toMatch(/Context/);
    expect(await context.getProperty("title")).toBe("Wuthering Heights");
  });

  test("setProperty() and getAggregation() call the UI5 methods", async ({ ui5 }) => {
    const go = await ui5.control(GO_BUTTON);
    await go.setProperty("text", "Search");
    expect(await go.getText()).toBe("Search");

    const items = await (await ui5.control(TABLE)).getAggregation<RemoteControl[]>("items");
    expect(items).toHaveLength(5);
    expect(items[0].className).toBe("sap.m.ColumnListItem");
  });

  test("release() frees a remote object", async ({ ui5 }) => {
    const [first] = await ui5.controls(ROW);
    const context = await first.getBindingContext();
    expect(await context.getPath()).toBe("/Books(201)");
    await context.release();
    await expect(context.getPath()).rejects.toThrow(/object handle h\d+ is no longer available/);
  });

  test("controlOrNull() returns the control when it exists", async ({ ui5 }) => {
    const go = await ui5.controlOrNull<Button>(GO_BUTTON);
    expect(go?.className).toBe("sap.m.Button");
    expect(await go?.getText()).toBe("Go");
  });

  test("helpers on a chain that doesn't end at a control fail at the test line", async ({ ui5 }) => {
    const error = await errorOf(
      ui5
        .control(GO_BUTTON)
        .getText()
        .exec(() => 1)
    );
    expect(error?.message).toMatch(/exec\(\) needs a control, but ui5\.control\(.*\)\.getText\(\) returned Go$/);
    expectErrorInSpecFile(error);
  });

  test("getBindingContextPath() waits until UI5 is idle", async ({ ui5 }) => {
    const [first, second] = await ui5.controls(ROW);
    const secondPath = await second.getBindingContextPath();
    expect(await first.getBindingContextPath()).not.toBe(secondPath);
    await first.exec((row: any, other: any) => {
      setTimeout(() => row.setBindingContext(other.getBindingContext()), 300);
    }, second);
    expect(await first.getBindingContextPath()).toBe(secondPath);
  });

  test("getBindingContextPath() works after a page reload", async ({ ui5, page }) => {
    const first = (await ui5.controls(ROW))[0];
    const path = await first.getBindingContextPath();
    await page.reload();
    expect(await first.getBindingContextPath()).toBe(path);
  });

  test("getBindingContextPath() reports a destroyed control at the test line", async ({ ui5 }) => {
    const first = (await ui5.controls(ROW))[0];
    await first.exec((row: any) => row.destroy());
    const error = await errorOf(first.getBindingContextPath());
    expect(error?.message).toMatch(/control '.*' does not exist \(anymore\)/);
    expectErrorInSpecFile(error);
  });

  test("exec() runs functions in the browser", async ({ ui5 }) => {
    const version = await ui5.exec(() => (window as any).sap.ui.version as string);
    expect(version).toMatch(/^1\./);

    const go = await ui5.control(GO_BUTTON);
    const info = await go.exec((control: any, suffix: string) => control.getText() + suffix, "!");
    expect(info).toBe("Go!");

    const sameButton = await ui5.exec((id: string) => (window as any).__pwui5.byId(id), go.id);
    expect((sameButton as RemoteControl).id).toBe(go.id);
  });

  test("exec() passes dates, undefined, and non-finite numbers unchanged", async ({ ui5 }) => {
    const received = await ui5.exec(
      (date: Date, missing: undefined, nan: number, inf: number, nested: { at: Date }) => [
        date instanceof Date ? date.toISOString() : typeof date,
        missing === undefined ? "undefined" : String(missing),
        Number.isNaN(nan) ? "NaN" : String(nan),
        inf === -Infinity ? "-Infinity" : String(inf),
        nested.at instanceof Date ? "nested Date" : typeof nested.at
      ],
      new Date(0),
      undefined,
      NaN,
      -Infinity,
      { at: new Date(0) }
    );
    expect(received).toEqual(["1970-01-01T00:00:00.000Z", "undefined", "NaN", "-Infinity", "nested Date"]);

    const go = await ui5.control(GO_BUTTON);
    expect(await go.exec((_control: any, date: Date) => date instanceof Date, new Date(0))).toBe(true);
  });

  test("passes remote controls as arguments", async ({ ui5 }) => {
    const go = await ui5.control(GO_BUTTON);
    const parent = await go.getParent();
    const aggregation = await go.exec((control: any) => control.sParentAggregationName as string);
    // The remote control is resolved to the same UI5 object in the browser (-1 otherwise).
    expect(await parent.indexOfAggregation(aggregation, go)).toBeGreaterThanOrEqual(0);
  });

  test("press() waits until the control is interactable", async ({ ui5 }) => {
    const go = await ui5.control(GO_BUTTON, { timeout: 2_000 });
    await go.exec((control: any) => control.setEnabled(false));
    await expect(go.press()).rejects.toThrow(/is not interactable .*enabled=false/);

    // Re-enabled shortly after, so press() waits and succeeds.
    await go.exec((control: any) => setTimeout(() => control.setEnabled(true), 500));
    await go.press();
  });

  test("the interaction option selects the inner DOM element for locator()", async ({ ui5 }) => {
    const root = await ui5.locator(AUTHOR_FILTER);
    expect(await root.evaluate((el) => el.tagName)).not.toBe("INPUT");
    const input = await ui5.locator({ ...AUTHOR_FILTER, interaction: "focus" });
    expect(await input.evaluate((el) => el.tagName)).toBe("INPUT");
    await input.fill("Edgar Allan Poe");
    expect(await ui5.control(AUTHOR_FILTER).getConditions()).toHaveLength(0); // not yet submitted
  });

  test("a missing interaction element fails right away with a clear message", async ({ ui5 }) => {
    const started = Date.now();
    await expect(
      ui5.locator({ ...AUTHOR_FILTER, interaction: { idSuffix: "doesNotExist" } }, { timeout: 5_000 })
    ).rejects.toThrow(/sap\.ui\.mdc\.FilterField#.* has no '\{"idSuffix":"doesNotExist"\}' element/);
    expect(Date.now() - started).toBeLessThan(4_000);
  });

  test("goTo({ route }) navigates with the app's router", async ({ ui5, page }) => {
    await ui5.goTo({ route: "BooksObjectPage", params: { key: "251" }, componentTargetInfo: undefined });
    expect(page.url()).toContain("#/Books(251)");
    await expect(ui5.control({ controlType: "sap.uxap.ObjectPageLayout" })).toBeUI5Visible();

    await expect(ui5.goTo({ route: "Nope" })).rejects.toThrow(
      /route 'Nope' does not exist .*routes: BooksList, BooksObjectPage/
    );
  });

  test("goTo({ route, componentId }) uses the router of that component", async ({ ui5, page }) => {
    // ComponentSupport prefixes the id from data-settings with the container's id.
    await ui5.goTo({ route: "BooksObjectPage", params: { key: "251" }, componentId: "container-fixture.books" });
    expect(page.url()).toContain("#/Books(251)");
    await expect(ui5.goTo({ route: "BooksList", componentId: "nope" })).rejects.toThrow(
      "playwright-ui5: component 'nope' does not exist"
    );
  });

  test("fails with a clear message when nothing matches", async ({ ui5 }) => {
    await expect(
      ui5.control({ controlType: "sap.m.Button", properties: { text: "Nope" } }, { timeout: 1500 })
    ).rejects.toThrow(/no control found for selector .*Nope/);
    expect(await ui5.controlOrNull({ id: "does-not-exist" }, { timeout: 500 })).toBeNull();
  });
});

test.describe("control API (app inside an iframe, like SAP Build Work Zone)", () => {
  test("finds the app iframe automatically", async ({ ui5, page }) => {
    await page.goto("/test/iframe.html");
    const frame = await ui5.appFrame();
    expect(frame).not.toBe(page.mainFrame());
    expect(frame.url()).toContain("/index.html");

    await ui5.enterText(AUTHOR_FILTER, "Charlotte Brontë");
    await ui5.press(GO_BUTTON);
    await expect(ui5.controls(ROW)).toHaveUI5Count(1);
    await expect(await ui5.locator(GO_BUTTON)).toBeVisible();
  });

  test("uses an explicit iframe selector", async ({ page }) => {
    test.info().annotations.push({ type: "option", description: "appFrame: '#application-frame'" });
    await page.goto("/test/iframe.html");
    const explicit = new UI5(page, { appFrame: "#application-frame" });
    expect((await explicit.appFrame()).url()).toContain("/index.html");
    expect(await (await explicit.control(GO_BUTTON)).getText()).toBe("Go");
  });

  test("resetAppFrame() and the deprecated resetFrame() forget the app frame", async ({ ui5, page }) => {
    await page.goto("/test/iframe.html");
    const frame = await ui5.appFrame();
    ui5.resetAppFrame();
    // Bracket access reads the private cache.
    expect(ui5["cachedFrame"]).toBeUndefined();
    expect(await ui5.appFrame()).toBe(frame);
    ui5.resetFrame();
    expect(ui5["cachedFrame"]).toBeUndefined();
  });
});

test.describe("control API without a loaded page", () => {
  test("goTo('#…') needs a loaded page or a baseURL", async ({ page }) => {
    await expect(new UI5(page).goTo("#Books-display")).rejects.toThrow(
      "playwright-ui5: goTo('#...') needs a loaded page or a baseURL"
    );
  });
});
