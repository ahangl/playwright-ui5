import { isDeepStrictEqual } from "node:util";
import { expect as baseExpect, type Expect, type ExpectMatcherState, type MatcherReturnType } from "@playwright/test";
import { internalsOf } from "./control/chain";
import { UI5Control } from "./control/remote";
import { controlLabel } from "./util/format";
import { withoutSteps } from "./util/step";
import { deadlineFor, sleep } from "./util/time";

/** A control or something that resolves to one: `ui5.control(...)`, a chain step, a `RemoteControl`. */
type ControlLike = UI5Control | PromiseLike<UI5Control>;
type MatcherOptions = { timeout?: number };

/** Waits between attempts, like Playwright's own retrying assertions. */
const RETRY_INTERVALS_MS = [100, 250, 500, 1000];

type Attempt<T> = { ok: true; value: T } | { ok: false; error: string };

interface RetryOutcome<T> {
  pass: boolean;
  lastAttempt: Attempt<T>;
  timeout: number;
}

function describeReceived(received: unknown): string {
  const internals = internalsOf(received);
  if (internals) return internals.description;
  if (received instanceof UI5Control) return controlLabel(received);
  return String(received);
}

/** Resolves the receiver to a control for one attempt (re-running the chain/selector each time). */
async function resolveControl(received: unknown, attemptTimeout: number): Promise<UI5Control> {
  if (received instanceof UI5Control) return received;
  const internals = internalsOf(received);
  if (!internals || internals.kind !== "chain") {
    throw new Error(
      "playwright-ui5: expected a control - pass ui5.control(selector), a chain like ui5.control(...).getItems(0), or a RemoteControl"
    );
  }
  const value = await internals.run({ timeout: attemptTimeout });
  if (!(value instanceof UI5Control)) {
    throw new Error(`${internals.description} returned ${String(value)}, not a control`);
  }
  return value;
}

/** Reads a property of the receiver's control for one attempt. */
function readProperty(received: unknown, name: string) {
  return async (attemptTimeout: number) => (await resolveControl(received, attemptTimeout)).getProperty(name);
}

function valueMatches(expected: unknown, value: unknown): boolean {
  if (expected instanceof RegExp) return typeof value === "string" && expected.test(value);
  return isDeepStrictEqual(value, expected);
}

/**
 * Reads a value until `check` passes (or fails, with `.not`) or the timeout is reached. Read errors
 * (for example, the control does not exist) count as "no match" and are retried.
 */
async function retry<T>(
  state: ExpectMatcherState,
  options: MatcherOptions | undefined,
  read: (attemptTimeout: number) => Promise<T>,
  check: (value: T) => boolean
): Promise<RetryOutcome<T>> {
  const timeout = options?.timeout ?? state.timeout;
  const deadline = deadlineFor(timeout);
  let lastAttempt: Attempt<T>;
  let pass: boolean;
  for (let i = 0; ; i++) {
    const remaining = deadline - Date.now();
    try {
      // The attempts aren't shown as steps: the matcher has its own step. Each attempt gets 0.2 to 2 s,
      // so a slow lookup leaves time for further attempts.
      const value = await withoutSteps(() => read(Math.max(200, Math.min(remaining, 2000))));
      lastAttempt = { ok: true, value };
      pass = check(value);
    } catch (e) {
      lastAttempt = { ok: false, error: e instanceof Error ? e.message.split("\n")[0] : String(e) };
      pass = false;
    }
    if (pass !== state.isNot) break;
    const wait = Math.min(RETRY_INTERVALS_MS[Math.min(i, RETRY_INTERVALS_MS.length - 1)], deadline - Date.now());
    if (wait <= 0) break;
    await sleep(wait);
  }
  return { pass, lastAttempt, timeout };
}

function matcherResult<T>(
  state: ExpectMatcherState,
  name: string,
  received: unknown,
  expected: unknown,
  outcome: RetryOutcome<T>,
  expectedLabel = "Expected"
): MatcherReturnType {
  const { pass, lastAttempt, timeout } = outcome;
  const utils = state.utils;
  return {
    name,
    pass,
    expected,
    actual: lastAttempt.ok ? lastAttempt.value : undefined,
    timeout,
    message: () =>
      [
        utils.matcherHint(name, undefined, expected === undefined ? "" : undefined, { isNot: state.isNot }),
        "",
        `Control: ${describeReceived(received)}`,
        ...(expected === undefined
          ? []
          : [`${expectedLabel}: ${state.isNot ? "not " : ""}${utils.printExpected(expected)}`]),
        `Received: ${lastAttempt.ok ? utils.printReceived(lastAttempt.value) : lastAttempt.error}`,
        "",
        `Timeout: ${timeout}ms`
      ].join("\n")
  };
}

/** The binding context path matcher, under its current or its deprecated name. */
async function bindingContextPathMatcher(
  state: ExpectMatcherState,
  name: string,
  received: ControlLike,
  expected: string | RegExp,
  options?: MatcherOptions & { modelName?: string }
) {
  const outcome = await retry(
    state,
    options,
    async (attemptTimeout) =>
      (await resolveControl(received, attemptTimeout)).getBindingContextPath(options?.modelName),
    (value) => valueMatches(expected, value)
  );
  return matcherResult(state, name, received, expected, outcome);
}

/** The UI5 matchers that {@link expect} adds. */
const ui5Matchers = {
  /** The control's property `name` equals `expected` (deep equality; a RegExp matches strings). */
  async toHaveUI5Property(
    this: ExpectMatcherState,
    received: ControlLike,
    name: string,
    expected: unknown,
    options?: MatcherOptions
  ) {
    const outcome = await retry(this, options, readProperty(received, name), (value) => valueMatches(expected, value));
    return matcherResult(this, "toHaveUI5Property", received, expected, outcome, `Expected ${name}`);
  },

  /** The control's `text` property equals `expected` (or matches the RegExp). */
  async toHaveUI5Text(
    this: ExpectMatcherState,
    received: ControlLike,
    expected: string | RegExp,
    options?: MatcherOptions
  ) {
    const outcome = await retry(this, options, readProperty(received, "text"), (value) =>
      valueMatches(expected, value)
    );
    return matcherResult(this, "toHaveUI5Text", received, expected, outcome);
  },

  /** The control's `enabled` property is true. */
  async toBeUI5Enabled(this: ExpectMatcherState, received: ControlLike, options?: MatcherOptions) {
    const outcome = await retry(this, options, readProperty(received, "enabled"), (value) => value === true);
    return matcherResult(this, "toBeUI5Enabled", received, undefined, outcome);
  },

  /** The control is rendered, its `visible` property isn't `false`, and its DOM element has a layout box. */
  async toBeUI5Visible(this: ExpectMatcherState, received: ControlLike, options?: MatcherOptions) {
    const outcome = await retry(
      this,
      options,
      async (attemptTimeout) =>
        (await resolveControl(received, attemptTimeout)).exec(
          (control: { getDomRef?: () => Element | null; getVisible?: () => boolean }) => {
            const dom = typeof control.getDomRef === "function" ? control.getDomRef() : null;
            const visible = typeof control.getVisible === "function" ? control.getVisible() !== false : true;
            return !!(visible && dom && dom.getClientRects().length > 0);
          }
        ),
      (value) => value === true
    );
    return matcherResult(this, "toBeUI5Visible", received, undefined, outcome);
  },

  /**
   * The path of the control's binding context (optionally of a named model) equals `expected`
   * (or matches the RegExp).
   */
  async toHaveUI5BindingContextPath(
    this: ExpectMatcherState,
    received: ControlLike,
    expected: string | RegExp,
    options?: MatcherOptions & { modelName?: string }
  ) {
    return bindingContextPathMatcher(this, "toHaveUI5BindingContextPath", received, expected, options);
  },

  /**
   * The path of the control's binding context equals `expected`.
   *
   * @deprecated Use `toHaveUI5BindingContextPath` instead. May be removed in the next major version.
   */
  async toHaveUI5BindingPath(
    this: ExpectMatcherState,
    received: ControlLike,
    expected: string | RegExp,
    options?: MatcherOptions & { modelName?: string }
  ) {
    return bindingContextPathMatcher(this, "toHaveUI5BindingPath", received, expected, options);
  },

  /** `ui5.controls(selector)` finds exactly `expected` controls. */
  async toHaveUI5Count(
    this: ExpectMatcherState,
    received: PromiseLike<UI5Control[]>,
    expected: number,
    options?: MatcherOptions
  ) {
    const internals = internalsOf(received);
    const outcome = await retry(
      this,
      options,
      async (attemptTimeout) => {
        if (!internals || internals.kind !== "controls") {
          throw new Error("playwright-ui5: toHaveUI5Count() expects ui5.controls(selector)");
        }
        // A controls query resolves to an array of controls.
        return ((await internals.run({ timeout: attemptTimeout })) as unknown[]).length;
      },
      (value) => value === expected
    );
    return matcherResult(this, "toHaveUI5Count", received, expected, outcome);
  }
};

/**
 * Playwright's `expect`, extended with retrying assertions for UI5 controls. Like Playwright's
 * locator assertions they re-run the selector/chain until the expectation is met or the
 * `expect` timeout is reached.
 *
 * @example
 * await expect(ui5.control(GO_BUTTON)).toBeUI5Enabled();
 * await expect(ui5.control(TABLE).getItems(0)).toHaveUI5BindingContextPath("/Books(201)");
 * await expect(ui5.controls({ controlType: "sap.m.ColumnListItem" })).toHaveUI5Count(2);
 */
export const expect: Expect<typeof ui5Matchers> = baseExpect.extend(ui5Matchers);
