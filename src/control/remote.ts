/* eslint-disable @typescript-eslint/no-explicit-any -- UI5 objects in the browser are untyped. */
import type { Frame, Locator } from "@playwright/test";
import { callBridge } from "../bridge/inject";
import type { ControlDescriptor, InteractOptions, Serialized } from "../browser/protocol";
import { controlLabel, enterTextTitle, formatArgs, shownText } from "../util/format";
import { errorAtSite } from "../util/stack";
import { step } from "../util/step";
import { createChainAfterAction, createChainFromRef, refreshOrKeep } from "./chain";
import { encodeArgs, REF } from "./encode";

const CTX = Symbol.for("playwright-ui5.ctx");

/** Frame and timeout of a remote control (internal). */
export function contextOf(control: UI5Control): RemoteContext {
  return (control as unknown as Record<symbol, RemoteContext>)[CTX];
}

/** Context shared by remote controls/objects: the frame they live in and timeouts. */
export interface RemoteContext {
  frame: Frame;
  timeout: number;
}

// Typing helpers: turn a UI5 class type (from @sapui5/types or @openui5/types) into its remote,
// promise-returning counterpart.
type Primitive = string | number | boolean | bigint | null | undefined | void;
type UI5ElementLike = { getId(): string; getMetadata(): unknown; getDomRef(...args: never[]): unknown };

/**
 * Remote representation of a value returned by a UI5 method. Distributes over unions, so `null`,
 * `undefined`, and primitive members (for example, of `Context | null | undefined`) stay as they are.
 */
export type Remote<R, Self = never> = 0 extends 1 & R
  ? any
  : R extends Primitive
    ? R
    : [R] extends [Self]
      ? RemoteControl<Self>
      : R extends Promise<infer P>
        ? Remote<P, Self>
        : R extends ReadonlyArray<infer E>
          ? Array<Remote<E>>
          : R extends UI5ElementLike
            ? RemoteControl<R>
            : R extends Date
              ? Date
              : RemoteObject<R>;

/**
 * A remote method: returns a {@link UI5Chain}. Getters of aggregations (no parameters, returning
 * an array of controls) also accept an index, like in wdi5: `table.getItems(0)`.
 */
type ChainMethod<F, T> = F extends (...args: infer A) => infer R
  ? A extends []
    ? [NonNullable<R>] extends [ReadonlyArray<infer E>]
      ? [E] extends [UI5ElementLike]
        ? ((...args: A) => UI5Chain<R, T>) & ((index: number) => UI5Chain<E>)
        : (...args: A) => UI5Chain<R, T>
      : (...args: A) => UI5Chain<R, T>
    : (...args: A) => UI5Chain<R, T>
  : never;

/** The methods of `T` as remote methods, except those that `Excluded` defines itself. */
type Promisified<T, Excluded> = {
  [K in keyof T as K extends keyof Excluded ? never : T[K] extends (...args: any[]) => any ? K : never]: ChainMethod<
    T[K],
    T
  >;
};

/**
 * Methods of an untyped control/object: any method can be called and returns an untyped chain.
 * (Not `any`, so that the UI5 `expect` matchers stay available on the result.)
 */
type DynamicMethods = { [method: string]: (...args: any[]) => UntypedChain };

/** Result of a method call on an untyped control/object: awaits to `any`, can be chained further. */
export type UntypedChain = Promise<any> & ControlChainHelpers & DynamicMethods;

/** Options of {@link UI5Control.enterText}. */
export interface EnterTextOptions {
  /**
   * Whether to clear the current value first. Default: `true`. `false` currently has no effect: UI5's
   * `RecordReplay.interactWithControl()` doesn't pass it on to the `EnterText` action.
   */
  clearTextFirst?: boolean;
  /**
   * Shows `***` instead of the text in step titles and error messages, for example, for passwords.
   * Playwright traces still contain the text.
   */
  mask?: boolean;
}

/** Helpers of {@link UI5Control} that can be called directly on a control chain. */
export interface ControlChainHelpers<T = unknown> {
  /** See {@link UI5Control.press}. The chain continues on the same control afterwards. */
  press(options?: { native?: boolean }): ControlChain<T>;
  /** See {@link UI5Control.enterText}. The chain continues on the same control afterwards. */
  enterText(text: string, options?: EnterTextOptions): ControlChain<T>;
  /** See {@link UI5Control.exec}. */
  exec<R, A extends unknown[]>(fn: (control: any, ...args: A) => R, ...args: A): Promise<Remote<Awaited<R>>>;
  /** Playwright locator of the control (resolves the chain first). */
  locator(): Promise<Locator>;
  /** See {@link UI5Control.getBindingContextPath}. */
  getBindingContextPath(modelName?: string): Promise<string | undefined>;
  /** See {@link UI5Control.reload}. */
  reload(): Promise<RemoteControl>;
}

/** No extra members (the identity of an intersection). */
type NoMembers = Record<never, never>;

/** Methods available on a chain whose (non-null) result is `N`. */
type ChainMembers<N, Self> = 0 extends 1 & N
  ? DynamicMethods
  : [N] extends [never]
    ? NoMembers
    : [N] extends [Primitive]
      ? NoMembers
      : [N] extends [Self]
        ? ControlChainMembers<Self>
        : [N] extends [Promise<infer P>]
          ? ChainMembers<NonNullable<P>, Self>
          : [N] extends [ReadonlyArray<unknown>]
            ? NoMembers
            : [N] extends [UI5ElementLike]
              ? ControlChainMembers<N>
              : [N] extends [Date]
                ? NoMembers
                : unknown extends N
                  ? DynamicMethods
                  : Promisified<N, NoMembers>;

type ControlChainMembers<T> = ControlChainHelpers<T> &
  (unknown extends T ? DynamicMethods : Promisified<T, ControlChainHelpers>);

/**
 * The result of a remote method call. Await it to get the value, or keep calling methods of the
 * result - the whole chain runs in one browser round trip when awaited:
 * `await ui5.control<Table>(sel).getItems(0).getBindingContextPath()`.
 *
 * Chains are lazy: nothing happens until they are awaited.
 */
export type UI5Chain<R, Self = never> = Promise<Remote<R, Self>> &
  // Only the object members of R offer methods: a mapped type over a primitive is the primitive
  // itself, which would turn the chain into `Promise & string`.
  ChainMembers<Exclude<R, Primitive>, Self>;

/** Result of `ui5.control<T>()`: the control (when awaited) or a chain of its methods. */
export type ControlChain<T = unknown> = Promise<RemoteControl<T>> & ControlChainMembers<T>;

/** Result of `ui5.controls<T>()`: all matching controls when awaited. */
export type ControlsQuery<T = unknown> = Promise<RemoteControl<T>[]>;

/**
 * A UI5 control living in the browser. Besides the helpers of {@link UI5Control}, every public
 * method of the control can be called directly and returns a promise, for example, `await button.getText()`.
 *
 * Pass the UI5 class as type parameter for typed methods: `ui5.control<Button>({...})`
 * (types from `@sapui5/types` / `@openui5/types`).
 */
export type RemoteControl<T = unknown> = UI5ControlActions<T> &
  UI5Control &
  (unknown extends T ? DynamicMethods : Promisified<T, UI5Control>);

/** Typed versions of {@link UI5Control.press} / {@link UI5Control.enterText}. */
interface UI5ControlActions<T> {
  press(options?: { native?: boolean }): ControlChain<T>;
  enterText(text: string, options?: EnterTextOptions): ControlChain<T>;
}

/** A non-control UI5 object (binding context, model, ...) living in the browser. */
export type RemoteObject<T = unknown> = UI5Object & (unknown extends T ? DynamicMethods : Promisified<T, UI5Object>);

/** Converts a value returned by the bridge: controls and objects become remote ones. */
export function decodeFromBrowser(value: Serialized, ctx: RemoteContext): unknown {
  switch (value.kind) {
    case "undefined":
      return undefined;
    case "value":
      return value.value;
    case "date":
      return new Date(value.iso);
    case "array":
      return value.items.map((item) => decodeFromBrowser(item, ctx));
    case "control":
      return createRemoteControl(ctx, value.control);
    case "object":
      return createRemoteObject(ctx, value.handle, value.className, value.methods);
  }
}

/** Makes the browser-side methods named in `target.methods` callable as `target.<method>(...)`. */
function withDynamicMethods<T extends { methods: readonly string[]; call(name: string, ...args: unknown[]): unknown }>(
  target: T
): T {
  return new Proxy(target, {
    get(proxied, prop, receiver) {
      if (prop in proxied) return Reflect.get(proxied, prop, receiver);
      if (typeof prop === "string" && proxied.methods.includes(prop)) {
        return (...args: unknown[]) => proxied.call(prop, ...args);
      }
      return undefined;
    }
  });
}

/**
 * A UI5 control living in the browser, with helpers that run in Node. Usually used as a
 * {@link RemoteControl}, which also offers the control's own methods.
 */
export class UI5Control {
  /** Global id of the control. */
  readonly id: string;
  /** Fully qualified UI5 class name, for example, `sap.m.Button`. */
  readonly className: string;
  /** Id of the control's root DOM element (null while not rendered). */
  readonly domRefId: string | null;
  /** Names of the public methods of the control. */
  readonly methods: readonly string[];

  constructor(
    private readonly ctx: RemoteContext,
    descriptor: ControlDescriptor
  ) {
    this.id = descriptor.id;
    this.className = descriptor.className;
    this.domRefId = descriptor.domRefId;
    this.methods = descriptor.methods;
    Object.defineProperty(this, REF, { value: { id: this.id }, enumerable: false });
    Object.defineProperty(this, CTX, { value: ctx, enumerable: false });
  }

  /** The frame the control lives in. */
  get frame(): Frame {
    return this.ctx.frame;
  }

  /**
   * Playwright locator for the control's root DOM element. Use it for native interactions,
   * `expect(...).toBeVisible()`, and screenshots.
   */
  locator(): Locator {
    const id = (this.domRefId ?? this.id).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    return this.ctx.frame.locator(`[id="${id}"]`);
  }

  /** Calls any method of the control in the browser. Returns a chain (see {@link UI5Chain}). */
  call<R = unknown>(method: string, ...args: unknown[]): Promise<R> {
    return createChainFromRef(this.ctx, { id: this.id }, controlLabel(this), method, args);
  }

  /** Value of the control's property `name` (`getProperty(name)` in the browser). */
  getProperty<R = unknown>(name: string): Promise<R> {
    return this.call<R>("getProperty", name);
  }

  /** Sets the control's property `name` (`setProperty(name, value)` in the browser). */
  async setProperty(name: string, value: unknown): Promise<void> {
    await this.call("setProperty", name, value);
  }

  /** Returns the aggregated control(s); arrays for multiple aggregations. */
  getAggregation<R = RemoteControl | RemoteControl[] | undefined>(name: string): Promise<R> {
    return this.call<R>("getAggregation", name);
  }

  /**
   * Path of the control's binding context (`getBindingContext(modelName).getPath()`), after UI5 is
   * idle. `undefined` if the control has no binding context.
   */
  getBindingContextPath(modelName?: string): Promise<string | undefined> {
    const args = modelName === undefined ? [] : [modelName];
    // Captured synchronously, so errors point at the caller's line.
    const site = new Error();
    return step(
      `${controlLabel(this)}.getBindingContextPath(${formatArgs(args)})`,
      async () => {
        try {
          return await callBridge<string | undefined>(
            this.ctx.frame,
            "getBindingContextPath",
            [this.id, modelName, this.ctx.timeout],
            this.ctx.timeout
          );
        } catch (e) {
          throw errorAtSite(e, site);
        }
      },
      site
    );
  }

  /**
   * Presses the control the way OPA does (`sap/ui/test/actions/Press` via RecordReplay), which
   * picks the right inner DOM element (for example, the search icon of a SearchField).
   * With `{ native: true }`, it does a real Playwright click on the control's DOM element instead.
   *
   * Starts right away. Returns a chain on the same control that continues after the press, for example
   * `await button.press().getText()`; awaiting it rejects if the press failed.
   */
  press(options: { native?: boolean } = {}): ControlChain {
    const done = step(`ui5: press ${controlLabel(this)}`, async () => {
      if (options.native) {
        await callBridge(this.ctx.frame, "waitForUI5", [this.ctx.timeout], this.ctx.timeout);
        // The control's timeout, like every other wait on it. 0 means no limit for Playwright too.
        await this.locator().click({ timeout: this.ctx.timeout });
      } else {
        await interact(this, { type: "PRESS" });
      }
      return refreshOrKeep(this);
    });
    return createChainAfterAction(`${controlLabel(this)}.press()`, done);
  }

  /**
   * Enters text the way OPA does (`EnterText` action: focuses, types, fires change).
   * `clearTextFirst` defaults to true. With `mask: true`, step titles and error messages show `***`
   * instead of the text.
   *
   * Starts right away. Returns a chain on the same control that continues afterwards, for example
   * `await input.enterText("Poe").getValue()`.
   */
  enterText(text: string, options: EnterTextOptions = {}): ControlChain {
    const done = step(enterTextTitle(text, controlLabel(this), options), async () => {
      await interact(this, { type: "ENTER_TEXT", text, clearTextFirst: options.clearTextFirst ?? true });
      return refreshOrKeep(this);
    });
    return createChainAfterAction(`${controlLabel(this)}.enterText(${formatArgs([shownText(text, options)])})`, done);
  }

  /**
   * Runs a function in the browser with the UI5 control as first argument. The function is
   * serialized, so it can't use variables from the test scope - pass them as arguments.
   * Return values are transferred like method results (controls become remote controls).
   */
  exec<R, A extends unknown[]>(fn: (control: any, ...args: A) => R, ...args: A): Promise<Remote<Awaited<R>>> {
    return step(`${controlLabel(this)}.exec(${formatArgs([fn, ...args])})`, async () => {
      await callBridge(this.ctx.frame, "waitForUI5", [this.ctx.timeout], this.ctx.timeout);
      const result = await this.ctx.frame.evaluate(execExpression(fn, [this, ...args]));
      // execExpression returns what the bridge's serialize() made of the function's result.
      return decodeFromBrowser(result as Serialized, this.ctx) as Remote<Awaited<R>>;
    });
  }

  /**
   * Re-reads the control's id, class name, and DOM reference (for example, after re-rendering) and
   * returns a fresh instance. Doesn't reload the page.
   */
  reload(): Promise<RemoteControl> {
    return step(`${controlLabel(this)}.reload()`, async () => {
      const descriptor = await callBridge<ControlDescriptor>(
        this.ctx.frame,
        "getControlDescriptor",
        [{ id: this.id }],
        this.ctx.timeout
      );
      return createRemoteControl(this.ctx, descriptor);
    });
  }

  toString(): string {
    return `UI5Control(${controlLabel(this)})`;
  }

  /** Readable output in Playwright error messages / console.log. */
  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return this.toString();
  }
}

/**
 * Presses or enters text in the browser. A function, not a method: every member of UI5Control
 * would hide the UI5 control's own method of that name.
 */
async function interact(control: UI5Control, options: InteractOptions): Promise<void> {
  const { frame, timeout } = contextOf(control);
  await callBridge(frame, "interact", [control.id, options, timeout], timeout);
}

/**
 * A UI5 object other than a control (binding context, model, ...) living in the browser. Usually
 * used as a {@link RemoteObject}, which also offers the object's own methods.
 */
export class UI5Object {
  /** Browser-side reference of the object. */
  readonly handle: string;
  /** UI5 class name (or JavaScript constructor name) of the object. */
  readonly className: string;
  /** Names of the public methods of the object. */
  readonly methods: readonly string[];

  constructor(
    private readonly ctx: RemoteContext,
    handle: string,
    className: string,
    methods: string[]
  ) {
    this.handle = handle;
    this.className = className;
    this.methods = methods;
    Object.defineProperty(this, REF, { value: { handle }, enumerable: false });
  }

  /** Calls any method of the object in the browser. Returns a chain (see {@link UI5Chain}). */
  call<R = unknown>(method: string, ...args: unknown[]): Promise<R> {
    return createChainFromRef(this.ctx, { handle: this.handle }, this.className, method, args);
  }

  /** Frees the browser-side reference. */
  async release(): Promise<void> {
    await callBridge(this.ctx.frame, "releaseHandles", [[this.handle]], this.ctx.timeout).catch(() => undefined);
  }

  toString(): string {
    return `UI5Object(${this.className})`;
  }

  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return this.toString();
  }
}

/**
 * Builds a self-contained expression that calls `fn` with the given args in the page and returns
 * the serialized result. Evaluated as a Playwright expression (via CDP), so it is not subject to
 * the page's Content-Security-Policy (no `eval` inside the page).
 */
export function execExpression(fn: (...args: any[]) => unknown, args: unknown[]): string {
  const payload = JSON.stringify(encodeArgs(args));
  return `(async () => {
    const __b = window.__pwui5;
    const __f = (${fn.toString()});
    const __v = await __f(...__b.deserialize(${payload}));
    return __b.serialize(__v);
  })()`;
}

/** Creates the remote control for a descriptor. */
export function createRemoteControl<T = unknown>(ctx: RemoteContext, descriptor: ControlDescriptor): RemoteControl<T> {
  // The proxy adds the control's own methods, which RemoteControl<T> describes.
  return withDynamicMethods(new UI5Control(ctx, descriptor)) as RemoteControl<T>;
}

/** Creates the remote object for a handle. */
export function createRemoteObject<T = unknown>(
  ctx: RemoteContext,
  handle: string,
  className: string,
  methods: string[]
): RemoteObject<T> {
  // The proxy adds the object's own methods, which RemoteObject<T> describes.
  return withDynamicMethods(new UI5Object(ctx, handle, className, methods)) as RemoteObject<T>;
}
