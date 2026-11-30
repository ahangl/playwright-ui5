/* eslint-disable @typescript-eslint/no-explicit-any -- UI5 objects in the browser are untyped. */
import { callBridge } from "../bridge/inject";
import type { ChainResult, ChainStep, ControlDescriptor, Hop, Ref } from "../browser/protocol";
import { enterTextTitle, formatArgs, shownText } from "../util/format";
import { errorAt, errorAtSite } from "../util/stack";
import { step, withoutSteps } from "../util/step";
import { encodeArgs, encodeForBrowser } from "./encode";
import { contextOf, createRemoteControl, decodeFromBrowser, UI5Control, type RemoteContext } from "./remote";
import { describeSelector, type UI5Selector } from "./selector";

/** Key of the {@link ChainInternals} of a chain or query. */
export const CHAIN = Symbol.for("playwright-ui5.chain");

/** What the `expect` matchers need of a chain or query. */
export interface ChainInternals {
  /** Human-readable description, for example, `ui5.control({...}).getItems(0)`. */
  readonly description: string;
  /** `"controls"` for `ui5.controls()` queries (resolve to an array of controls). */
  readonly kind: "chain" | "controls";
  /** Runs the chain/query again (not cached). `timeout` overrides the wait for UI5 / the control. */
  run(options?: { timeout?: number }): Promise<unknown>;
}

/** The internals of a chain or query, or `undefined` for any other value. */
export function internalsOf(value: unknown): ChainInternals | undefined {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return undefined;
  // Read, not checked with `in`: chains are proxies that only answer CHAIN in their get trap.
  return (value as Record<symbol, ChainInternals | undefined>)[CHAIN];
}

type Start = { selector: UI5Selector } | { ref: Ref };

/** Where a chain starts: a control selector (`ui5.control`) or an existing remote control/object. */
export interface ChainSource {
  /**
   * Frame/timeouts and the start of the chain. Called when the chain runs; it may first wait for
   * something (for example, a `press()` that the chain continues after).
   */
  resolve(timeout?: number): Promise<{ ctx: RemoteContext; start: Start }>;
  /** The start in step titles and error messages, for example, `ui5.control({"id":"go"})` or `sap.m.Button#go`. */
  label: string;
  /**
   * The value of the chain while it has no steps, without a step of its own, for example, the control
   * that `press()` acted on. Only `await chain` uses it; re-runs (`expect` matchers) always go to the
   * browser.
   */
  value?: () => Promise<unknown>;
}

/** Helpers of {@link UI5Control} that are available on a control chain (they resolve it first). */
const CONTROL_HELPERS = new Set(["exec", "locator", "getBindingContextPath", "reload"]);
/** Actions: they run right away, and the chain continues on the same control afterwards. */
const CONTROL_ACTIONS = new Set(["press", "enterText"]);

function describeCall(call: ChainStep): string {
  return `${call.method}(${formatArgs(call.args)})`;
}

function describeSteps(steps: ChainStep[]): string {
  return steps.map((call) => "." + describeCall(call)).join("");
}

function describeHop(hop: Hop | undefined): string {
  if (!hop) return "?";
  if (hop.id) return `${hop.type}#${hop.id}`;
  if (hop.length !== undefined) return `${hop.type}(${hop.length})`;
  return hop.type;
}

/** Runs a chain as a step (titled like the chain, located at the caller's line). */
async function runChainAsStep(
  source: ChainSource,
  steps: ChainStep[],
  description: string,
  site: Error,
  timeout?: number
): Promise<unknown> {
  return step(description, () => runChain(source, steps, description, site, timeout), site);
}

async function runChain(
  source: ChainSource,
  steps: ChainStep[],
  description: string,
  site: Error,
  timeout?: number
): Promise<unknown> {
  let ctx: RemoteContext;
  let start: Start;
  let result: ChainResult;
  try {
    ({ ctx, start } = await source.resolve(timeout));
    const wireSteps = steps.map((call) => ({ method: call.method, args: encodeArgs(call.args) }));
    result = await callBridge<ChainResult>(
      ctx.frame,
      "runChain",
      [encodeForBrowser(start), wireSteps, ctx.timeout],
      ctx.timeout
    );
  } catch (e) {
    throw errorAtSite(e, site);
  }
  if (result.ok) return decodeFromBrowser(result.value, ctx);

  if (result.notFound && "selector" in start) {
    throw errorAt(
      `playwright-ui5: no control found for selector ${describeSelector(start.selector)} within ${ctx.timeout}ms` +
        (steps.length ? `\n  in ${description}` : ""),
      site
    );
  }
  const { failedAt } = result;
  if (failedAt < 0 || steps.length === 0) throw errorAt(result.error, site);
  const lines = [`playwright-ui5: ${description} failed at .${describeCall(steps[failedAt])}:`];
  lines.push(`  ${result.error}`);
  lines.push(`  ✔ ${source.label} → ${describeHop(result.hops[0])}`);
  for (let i = 0; i < failedAt; i++) {
    lines.push(`  ✔ ${describeCall(steps[i])} → ${describeHop(result.hops[i + 1])}`);
  }
  lines.push(`  ✘ ${describeCall(steps[failedAt])}`);
  throw errorAt(lines.join("\n"), site);
}

/** A chain source's `value()`, with errors pointing at the caller's line like those of `runChain`. */
async function sourceValue(value: () => Promise<unknown>, site: Error): Promise<unknown> {
  try {
    return await value();
  } catch (e) {
    throw errorAtSite(e, site);
  }
}

/**
 * The control after an action, freshly described (the action may have re-rendered it). If the
 * action destroyed it (for example, the OK button of a dialog), the old description is kept.
 */
export function refreshOrKeep(control: UI5Control): Promise<UI5Control> {
  return withoutSteps(() => control.reload()).catch(() => control);
}

function withTimeoutOverride(ctx: RemoteContext, timeout?: number): RemoteContext {
  // Like UI5.context(): only `undefined` falls back, so `0` (no limit) is kept.
  return timeout === undefined ? ctx : { ...ctx, timeout };
}

/**
 * A recorded chain of method calls. It runs (in one browser round trip) when it is awaited, and
 * the result is cached: awaiting the same chain object twice runs it once.
 */
export function createChain(source: ChainSource, steps: ChainStep[], site: Error): any {
  const description = source.label + describeSteps(steps);
  let cached: Promise<unknown> | undefined;
  const resultOnce = () =>
    (cached ??=
      !steps.length && source.value
        ? sourceValue(source.value, site)
        : runChainAsStep(source, steps, description, site));

  const internals: ChainInternals = {
    description,
    kind: "chain",
    run: (options = {}) => runChainAsStep(source, steps, description, site, options.timeout)
  };

  /** Resolves the chain and checks that it ends at a control (for helpers and actions). */
  const resolveControl = async (helper: string): Promise<UI5Control> => {
    const value = await resultOnce();
    if (!(value instanceof UI5Control)) {
      throw errorAt(`playwright-ui5: ${helper}() needs a control, but ${description} returned ${String(value)}`, site);
    }
    return value;
  };

  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === CHAIN) return internals;
        if (prop === "then" || prop === "catch" || prop === "finally") {
          const promise = resultOnce();
          return (promise as any)[prop].bind(promise);
        }
        if (prop === "toString" || prop === Symbol.for("nodejs.util.inspect.custom")) {
          return () => `UI5Chain(${description})`;
        }
        if (typeof prop !== "string") return undefined;
        if (CONTROL_HELPERS.has(prop)) {
          return (...args: unknown[]) => {
            const helperSite = new Error();
            // One step for resolving the chain and running the helper.
            return step(
              `${description}.${prop}(${formatArgs(args)})`,
              () => withoutSteps(async () => ((await resolveControl(prop)) as any)[prop](...args)),
              helperSite
            );
          };
        }
        if (CONTROL_ACTIONS.has(prop)) {
          return (...args: unknown[]) => {
            const actionSite = new Error();
            const title =
              prop === "press" ? `ui5: press ${description}` : enterTextTitle(args[0], description, args[1]);
            const shownArgs = prop === "enterText" ? [shownText(args[0], args[1]), ...args.slice(1)] : args;
            // Start right away (like UI5Control.press), as one step for the lookup and the action.
            // The returned chain continues on the same control afterwards.
            const acted = step(
              title,
              () =>
                withoutSteps(async () => {
                  const control = await resolveControl(prop);
                  // The action's chain resolves to the freshly described control (see refreshOrKeep).
                  return (await (control as any)[prop](...args)) as UI5Control;
                }),
              actionSite
            );
            return createChainAfterAction(`${description}.${prop}(${formatArgs(shownArgs)})`, acted, actionSite);
          };
        }
        return (...args: unknown[]) => createChain(source, [...steps, { method: prop, args }], new Error());
      }
    }
  );
}

/** Starts a chain from an existing remote control or object (calling one of its methods). */
export function createChainFromRef(ctx: RemoteContext, ref: Ref, label: string, method: string, args: unknown[]): any {
  return createChain(
    { label, resolve: async (timeout) => ({ ctx: withTimeoutOverride(ctx, timeout), start: { ref } }) },
    [{ method, args }],
    new Error()
  );
}

/**
 * A chain on a control that continues after `action` (an action that already started and
 * resolves to the control afterwards), for example, the result of `control.press()`.
 */
export function createChainAfterAction(label: string, action: Promise<UI5Control>, site: Error = new Error()): any {
  return createChain(
    {
      label,
      value: () => action,
      resolve: async (timeout) => {
        const control = await action;
        return { ctx: withTimeoutOverride(contextOf(control), timeout), start: { ref: { id: control.id } } };
      }
    },
    [],
    site
  );
}

/**
 * Result of `ui5.controls()`: awaitable like a promise (cached), and re-runnable by the `expect`
 * matchers, for example, `await expect(ui5.controls(ROW)).toHaveUI5Count(2)`.
 */
export function createControlsQuery(
  resolveContext: (timeout?: number) => Promise<RemoteContext>,
  selector: UI5Selector,
  site: Error,
  labelPrefix = "ui5"
): any {
  const description = `${labelPrefix}.controls(${describeSelector(selector)})`;
  const run = (options: { timeout?: number } = {}) =>
    step(
      description,
      async () => {
        try {
          const context = await resolveContext(options.timeout);
          const descriptors = await callBridge<ControlDescriptor[]>(
            context.frame,
            "findControls",
            [encodeForBrowser(selector), context.timeout],
            context.timeout
          );
          return descriptors.map((descriptor) => createRemoteControl(context, descriptor));
        } catch (e) {
          // Values that aren't errors are rethrown as they are.
          throw e instanceof Error ? errorAt(e.message, site) : e;
        }
      },
      site
    );
  let cached: Promise<unknown> | undefined;
  const runOnce = () => (cached ??= run());
  const internals: ChainInternals = { description, kind: "controls", run };
  return {
    [CHAIN]: internals,
    then: (onFulfilled?: any, onRejected?: any) => runOnce().then(onFulfilled, onRejected),
    catch: (onRejected?: any) => runOnce().catch(onRejected),
    finally: (onFinally?: any) => runOnce().finally(onFinally),
    toString: () => `UI5Query(${description})`
  };
}
