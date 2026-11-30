import { test, expect, type RemoteControl, type RemoteObject } from "@ahangl/playwright-ui5";
import type Button from "sap/m/Button";
import type ListItemBase from "sap/m/ListItemBase";
import type Table from "sap/m/Table";
import type ManagedObject from "sap/ui/base/ManagedObject";
import type ElementMetadata from "sap/ui/core/ElementMetadata";
import type TooltipBase from "sap/ui/core/TooltipBase";
import type Context from "sap/ui/model/Context";
import type Model from "sap/ui/model/Model";

// Type test only (npm run typecheck), compiled with @sapui5/types (test/types/with-sapui5). It is not a
// Playwright test file and never runs.

/** `true` only if `A` and `B` are the same type (`any` matches nothing but `any`). */
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/** `expectType<Expected>()(value)` compiles only if `value` has exactly the type `Expected`. */
function expectType<Expected>() {
  return <Actual>(value: Actual & (Equal<Actual, Expected> extends true ? unknown : never)): void => void value;
}

const GO_BUTTON = { controlType: "sap.m.Button", properties: { text: "Go" } };
const TABLE = { controlType: "sap.m.Table" };

test("typed controls have the methods of their UI5 class", async ({ ui5 }) => {
  const go = await ui5.control<Button>(GO_BUTTON);
  expectType<RemoteControl<Button>>()(go);
  expectType<string>()(await go.getText());
  expectType<boolean>()(await go.getEnabled());

  // @ts-expect-error -- sap.m.Button has no such method
  void go.getNope();
  // @ts-expect-error -- setText() takes a string
  void go.setText(42);
  // @ts-expect-error -- only getters of aggregations take an index
  void go.getText(0);
});

test("getters of aggregations also take an index", async ({ ui5 }) => {
  expectType<RemoteControl<ListItemBase>[]>()(await ui5.control<Table>(TABLE).getItems());
  expectType<RemoteControl<ListItemBase>>()(await ui5.control<Table>(TABLE).getItems(0));

  // @ts-expect-error -- the index is a number
  void ui5.control<Table>(TABLE).getItems("0");
});

test("chains keep the type of each step", async ({ ui5 }) => {
  expectType<string | undefined>()(await ui5.control<Table>(TABLE).getItems(0).getBindingContextPath());

  // press() and enterText() continue on the same control.
  expectType<string>()(await ui5.control<Button>(GO_BUTTON).press().getText());
  expectType<RemoteControl<Button>>()(await ui5.control<Button>(GO_BUTTON).press());

  // Objects other than controls are remote objects with typed methods. A chain calls through even
  // if a step may return null; at runtime it fails with "previous step returned null".
  expectType<string>()(await ui5.control<Table>(TABLE).getItems(0).getBindingContext().getPath());
  expectType<RemoteObject<ElementMetadata>>()(await ui5.control<Table>(TABLE).getMetadata());
});

test("awaited results keep null, undefined, and primitive members of the UI5 return type", async ({ ui5 }) => {
  const go = await ui5.control<Button>(GO_BUTTON);
  expectType<RemoteObject<Context> | null | undefined>()(
    await ui5.control<Table>(TABLE).getItems(0).getBindingContext()
  );
  expectType<RemoteObject<ManagedObject> | null>()(await go.getParent());
  expectType<RemoteObject<Model> | undefined>()(await go.getModel());
  expectType<string | RemoteControl<TooltipBase> | null>()(await go.getTooltip());
  expectType<string | null>()(await ui5.exec(() => null as string | null));
});

test("helpers of the library take precedence over UI5 methods of the same name", async ({ ui5 }) => {
  const go = await ui5.control<Button>(GO_BUTTON);
  expectType<string>()(await go.getProperty<string>("text"));
  expectType<RemoteControl>()(await go.reload());
});

test("untyped controls accept any method", async ({ ui5 }) => {
  const go = await ui5.control(GO_BUTTON);
  // Any method compiles, and the result is `any`.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the expected type
  expectType<any>()(await go.aMethodThatButtonDoesNotHave(1, "two"));
  // The UI5 matchers stay available on untyped chains.
  await expect(go.getParent()).toBeUI5Visible();
});

test("matchers check their receiver", async ({ ui5 }) => {
  await expect(ui5.controls(GO_BUTTON)).toHaveUI5Count(1);
  // @ts-expect-error -- toHaveUI5Count() takes ui5.controls(), not a single control
  await expect(ui5.control(GO_BUTTON)).toHaveUI5Count(1);
  // @ts-expect-error -- the UI5 matchers take a control
  await expect("Go").toBeUI5Enabled();
});

test("deprecated names still compile", async ({ ui5 }) => {
  ui5.resetFrame();
  await expect(ui5.control(GO_BUTTON)).toHaveUI5BindingPath("/Books(201)");
});
