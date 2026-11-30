import { refOf } from "./encode";

/**
 * UI5 control selector, as understood by `sap/ui/test/RecordReplay` (the same format wdi5 and
 * UI5 OPA declarative matchers use). String values can be replaced by RegExp objects where UI5
 * supports it (for example, `id`, `properties`).
 */
export interface UI5Selector {
  /** Global control id, or a RegExp. With `viewName`/`viewId` it is the id relative to the view. */
  id?: string | RegExp;
  viewName?: string;
  viewId?: string;
  /** Fully qualified control class, for example, `"sap.m.Button"`. */
  controlType?: string;
  /** Property values the control must have, for example, `{ text: "Save" }`. */
  properties?: Record<string, unknown>;
  bindingPath?: {
    path?: string;
    propertyPath?: string;
    modelName?: string;
  };
  i18NText?: {
    propertyName: string;
    key: string;
    modelName?: string;
    parameters?: unknown[];
    useLibraryBundle?: boolean;
  };
  labelFor?: {
    text?: string;
    key?: string;
    modelName?: string;
    propertyName?: string;
  };
  ancestor?: UI5Selector;
  descendant?: UI5Selector;
  sibling?: UI5Selector;
  /** Only match controls that can be interacted with (visible, enabled, not busy). */
  interactable?: boolean;
  /** Only search inside open dialogs/popovers. */
  searchOpenDialogs?: boolean;
  /**
   * Which DOM element of the control `locator()` and `press({ native: true })` use (as in wdi5 /
   * RecordReplay): `"root"` (default), `"focus"` (for example, the inner `<input>`), `"press"`, `"auto"`,
   * or `{ idSuffix }` for the element with id `<control id>-<idSuffix>`.
   */
  interaction?: "root" | "focus" | "press" | "auto" | { idSuffix: string };
  [key: string]: unknown;
}

/**
 * The selector as JSON for step titles and error messages, with regular expressions, dates,
 * `NaN`, `Infinity`, and remote controls written readably, for example, `{"id":"/^go/i"}`.
 */
export function describeSelector(selector: UI5Selector): string {
  try {
    // `this[key]` is the value before JSON.stringify applied toJSON() (which turns dates into strings).
    return JSON.stringify(selector, function (this: Record<string, unknown>, key: string, value: unknown) {
      const original = this[key];
      if (original instanceof RegExp) return String(original);
      if (original instanceof Date) return Number.isNaN(original.getTime()) ? "Invalid Date" : original.toISOString();
      if (typeof original === "number" && !Number.isFinite(original)) return String(original);
      if (refOf(original)) return String(original);
      return value;
    });
  } catch {
    return String(selector);
  }
}
