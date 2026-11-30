/* eslint-disable @typescript-eslint/no-explicit-any -- UI5 controls inside exec() callbacks are untyped. */
import { test, expect } from "@ahangl/playwright-ui5";
import { AUTHOR_FILTER, GO_BUTTON, ROW, TABLE, errorOf } from "./helpers";

test.describe("UI5 matchers", () => {
  test.beforeEach(async ({ ui5 }) => {
    await ui5.goTo("/index.html");
  });

  test("retries until the property changes", async ({ ui5 }) => {
    const go = await ui5.control(GO_BUTTON);
    await go.exec((control: any) => {
      control.setEnabled(false);
      // Longer than the timeouts UI5 itself waits for, so waitForUI5() alone wouldn't see the change.
      setTimeout(() => control.setEnabled(true), 1500);
    });
    await expect(go).not.toBeUI5Enabled({ timeout: 300 });
    await expect(ui5.control(GO_BUTTON)).toBeUI5Enabled();
    await expect(go).toHaveUI5Property("enabled", true);
  });

  test("toHaveUI5Text() matches text and RegExp, also with .not", async ({ ui5 }) => {
    await expect(ui5.control(GO_BUTTON)).toHaveUI5Text("Go");
    await expect(ui5.control(GO_BUTTON)).toHaveUI5Text(/^g/i);
    await expect(ui5.control(GO_BUTTON)).not.toHaveUI5Text("Stop");
  });

  test("toHaveUI5Count() counts the matches of a selector", async ({ ui5 }) => {
    await expect(ui5.controls(ROW)).toHaveUI5Count(5);
    await ui5.enterText(AUTHOR_FILTER, "Edgar Allan Poe");
    await ui5.press(GO_BUTTON);
    await expect(ui5.controls(ROW)).toHaveUI5Count(2);
  });

  test("work on chains", async ({ ui5 }) => {
    await expect(ui5.control(TABLE).getItems(0)).toHaveUI5BindingContextPath("/Books(201)");
    await expect(ui5.control(TABLE).getItems(0)).toHaveUI5BindingContextPath(/^\/Books\(\d+\)$/);
    await expect(ui5.control(TABLE).getItems(0)).toBeUI5Visible();
  });

  test("the deprecated toHaveUI5BindingPath() still works", async ({ ui5 }) => {
    await expect(ui5.control(TABLE).getItems(0)).toHaveUI5BindingPath("/Books(201)");
  });

  test("toBeUI5Visible() fails for a hidden control and for a missing one", async ({ ui5 }) => {
    const go = await ui5.control(GO_BUTTON);
    await go.exec((control: any) => control.setVisible(false));
    await expect(go).not.toBeUI5Visible();
    await expect(ui5.control({ id: "does-not-exist" })).not.toBeUI5Visible({ timeout: 500 });
  });

  test("toBeUI5Visible() fails for a control hidden with CSS", async ({ ui5 }) => {
    const go = await ui5.control(GO_BUTTON);
    await expect(go).toBeUI5Visible();
    await go.exec((control: any) => (control.getDomRef().style.display = "none"));
    expect(await go.getVisible()).toBe(true);
    await expect(go).not.toBeUI5Visible();
  });

  test("toHaveUI5Property() compares with deep equality or a RegExp", async ({ ui5 }) => {
    await expect(ui5.control(GO_BUTTON)).toHaveUI5Property("text", /^G/);
    await ui5.enterText(AUTHOR_FILTER, "Edgar Allan Poe");
    const condition = { operator: "EQ", values: ["Edgar Allan Poe"], isEmpty: null, validated: "NotValidated" };
    await expect(ui5.control(AUTHOR_FILTER)).toHaveUI5Property("conditions", [condition]);
    await expect(ui5.control(AUTHOR_FILTER)).not.toHaveUI5Property("conditions", [{ ...condition, values: ["Poe"] }]);
  });

  test("toHaveUI5BindingContextPath() takes a modelName", async ({ ui5 }) => {
    const go = await ui5.control(GO_BUTTON);
    await go.exec(async (control: any) => {
      const [JSONModel] = await new Promise<any[]>((resolve) =>
        (window as any).sap.ui.require(["sap/ui/model/json/JSONModel"], (...modules: any[]) => resolve(modules))
      );
      control.setModel(new JSONModel({ shelf: [{ title: "The Raven" }] }), "library");
      control.bindElement({ path: "/shelf/0", model: "library" });
    });
    await expect(go).toHaveUI5BindingContextPath("/shelf/0", { modelName: "library" });
    expect(await go.getBindingContextPath("library")).toBe("/shelf/0");
  });

  test("explain a wrong receiver", async ({ ui5 }) => {
    // TypeScript rejects these receivers; JavaScript tests get a runtime message.
    // @ts-expect-error -- toHaveUI5Count() takes ui5.controls()
    const count = await errorOf(expect(ui5.control(GO_BUTTON)).toHaveUI5Count(1, { timeout: 500 }));
    expect(count?.message).toContain("Received: playwright-ui5: toHaveUI5Count() expects ui5.controls(selector)");
    // @ts-expect-error -- the UI5 matchers take a control
    const plain = await errorOf(expect("Go").toBeUI5Enabled({ timeout: 500 }));
    expect(plain?.message).toContain("Received: playwright-ui5: expected a control - pass ui5.control(selector)");
  });

  test("the failure message shows the control, the expected value, and the received value", async ({ ui5 }) => {
    const error = await errorOf(expect(ui5.control(GO_BUTTON)).toHaveUI5Text("Stop", { timeout: 1000 }));
    // eslint-disable-next-line no-control-regex -- drops the ANSI color codes
    if (error) error.message = error.message.replace(/\u001b\[\d+m/g, "");
    expect(error?.message).toContain("toHaveUI5Text");
    expect(error?.message).toContain('Control: ui5.control({"controlType":"sap.m.Button","properties":{"text":"Go"}})');
    expect(error?.message).toContain('Expected: "Stop"');
    expect(error?.message).toContain('Received: "Go"');
    expect(error?.message).toContain("Timeout: 1000ms");
  });
});
