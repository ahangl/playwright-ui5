/**
 * Browser-side bridge. Bundled as an IIFE and injected into the frame that hosts the UI5 app
 * (and, for Shell page objects, into the launchpad frame). Exposes `window.__pwui5`.
 *
 * Everything that crosses the Node <-> browser boundary is plain JSON (see ./protocol.ts). UI5
 * objects stay in the browser and are referenced by control id (elements) or by a handle (any
 * other object).
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- UI5 objects in the browser are untyped. */
import type {
  BridgeSettings,
  ChainResult,
  ChainStart,
  ChainStep,
  ControlDescriptor,
  FeInitOptions,
  FePageSpec,
  FeRunResult,
  FeStep,
  Hop,
  InteractOptions,
  LogEntry,
  NavToOptions,
  Ref,
  Serialized
} from "./protocol";

// Makes this file an ES module. Without it, esbuild treats the file as CommonJS and wraps the
// bundle in a module helper.
export {};

declare const sap: any;

// Bump when ./protocol.ts or the members of `window.__pwui5` change: a bridge of another version
// in the frame is replaced, not reused.
const BRIDGE_VERSION = "2";

(function () {
  const win = window as any;
  if (win.__pwui5 && win.__pwui5.bridgeVersion === BRIDGE_VERSION) {
    return;
  }
  // No UI5 in this document: the frame navigated after Node found UI5. A bridge installed now would
  // keep a rejected `ready` and block the retry.
  if (!(win.sap && win.sap.ui && typeof win.sap.ui.require === "function")) {
    return;
  }

  // ---- Setup and module loading ----

  /** UI5 modules the bridge loaded, by short name. */
  const modules: Record<string, any> = {};

  function requireModules(names: string[]): Promise<any[]> {
    return new Promise((resolve, reject) => {
      sap.ui.require(names, (...loaded: any[]) => resolve(loaded), reject);
    });
  }

  function whenCoreReady(): Promise<void> {
    // Core.ready() exists in newer UI5 versions only; older ones have isInitialized() and attachInit().
    const Core = modules.Core;
    if (Core && typeof Core.ready === "function") {
      return Core.ready();
    }
    const core = sap.ui.getCore();
    if (core.isInitialized && core.isInitialized()) {
      return Promise.resolve();
    }
    return new Promise((resolve) => core.attachInit(resolve));
  }

  const ready: Promise<void> = requireModules([
    "sap/ui/test/RecordReplay",
    "sap/ui/core/Element",
    "sap/ui/core/Core"
  ]).then(([RecordReplay, Element, Core]) => {
    modules.RecordReplay = RecordReplay;
    modules.Element = Element;
    modules.Core = Core;
    return whenCoreReady();
  });

  function sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function errorMessage(e: any): string {
    if (!e) return "Unknown error";
    if (typeof e === "string") return e;
    return e.errorMessage || e.message || String(e);
  }

  /** UI5 class name, or the JavaScript type, of a value - for error messages. */
  function typeNameOf(value: any): string {
    if (value === null) return "null";
    if (typeof value !== "object" && typeof value !== "function") return typeof value;
    if (typeof value.getMetadata === "function") return value.getMetadata().getName();
    if (Array.isArray(value)) return "Array";
    return Object.getPrototypeOf(value)?.constructor?.name ?? "Object";
  }

  /**
   * A timeout for RecordReplay.waitForUI5, which needs a positive number. `0` means no limit, like in
   * Playwright; UI5 only compares the elapsed time against it, so a very large value works.
   */
  function toRecordReplayTimeout(timeout: number): number {
    return timeout === 0 || !Number.isFinite(timeout) ? Number.MAX_SAFE_INTEGER : timeout;
  }

  /** The time until which to keep trying. `0` means no limit, like in Playwright. */
  function deadlineFor(timeout: number): number {
    return timeout === 0 ? Infinity : Date.now() + timeout;
  }

  async function waitForUI5(timeout: number): Promise<void> {
    await ready;
    await modules.RecordReplay.waitForUI5({ timeout: toRecordReplayTimeout(timeout), interval: 100 });
  }

  // ---- Serialization and handles ----

  /** Objects sent to Node as handles, by handle id. */
  const handles = new Map<string, unknown>();
  let handleSeq = 0;
  const methodCache = new Map<string, string[]>();

  /** Names of the public methods of an object (cached per UI5 class). */
  function methodsOf(obj: any): string[] {
    const className = obj && typeof obj.getMetadata === "function" ? obj.getMetadata().getName() : undefined;
    const cached = className ? methodCache.get(className) : undefined;
    if (cached) return cached;
    const names = new Set<string>();
    let proto = Object.getPrototypeOf(obj);
    while (proto && proto !== Object.prototype) {
      for (const name of Object.getOwnPropertyNames(proto)) {
        // A `then` method would make the remote object look like a promise in Node.
        if (name === "constructor" || name.startsWith("_") || name === "then") continue;
        const descriptor = Object.getOwnPropertyDescriptor(proto, name);
        if (descriptor && typeof descriptor.value === "function") names.add(name);
      }
      proto = Object.getPrototypeOf(proto);
    }
    const result = [...names].sort();
    if (className) methodCache.set(className, result);
    return result;
  }

  /**
   * Describes a control for Node. With `interactionElement` (the element a selector's `interaction`
   * designates), `domRefId` is that element's id instead of the root's.
   */
  function toDescriptor(control: any, interactionElement?: Element | null): ControlDescriptor {
    const dom = interactionElement ?? (typeof control.getDomRef === "function" ? control.getDomRef() : null);
    return {
      id: control.getId(),
      className: control.getMetadata().getName(),
      domRefId: dom && dom.id ? dom.id : null,
      methods: methodsOf(control)
    };
  }

  function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (value === null || typeof value !== "object") return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  }

  /** Converts a value for Node. Controls become descriptors, other non-JSON objects handles. */
  function serialize(value: unknown, depth = 0): Serialized {
    if (value === undefined || typeof value === "function" || typeof value === "symbol") return { kind: "undefined" };
    if (value === null || typeof value !== "object") {
      return { kind: "value", value: typeof value === "bigint" ? String(value) : value };
    }
    if (modules.Element && value instanceof modules.Element) return { kind: "control", control: toDescriptor(value) };
    if (value instanceof Date) return { kind: "date", iso: value.toISOString() };
    if (Array.isArray(value) && depth < 3) {
      return { kind: "array", items: value.map((item) => serialize(item, depth + 1)) };
    }
    if (isPlainObject(value) || Array.isArray(value)) {
      try {
        return { kind: "value", value: JSON.parse(JSON.stringify(value)) };
      } catch {
        // cyclic or otherwise not JSON-able -> keep it as a handle
      }
    }
    const handle = "h" + ++handleSeq;
    handles.set(handle, value);
    return { kind: "object", handle, className: typeNameOf(value), methods: methodsOf(value) };
  }

  /** Decodes arguments that Node encoded with `encodeForBrowser` (see ./protocol.ts for the markers). */
  function deserialize(value: any): any {
    if (Array.isArray(value)) return value.map(deserialize);
    if (!isPlainObject(value)) return value;
    if ("__pwui5RegExp" in value) {
      // encodeForBrowser writes { source, flags } here.
      const { source, flags } = value.__pwui5RegExp as { source: string; flags: string };
      return new RegExp(source, flags);
    }
    // encodeForBrowser writes a Ref here.
    if ("__pwui5Ref" in value) return resolveRef(value.__pwui5Ref as Ref);
    if ("__pwui5Date" in value) return new Date(typeof value.__pwui5Date === "string" ? value.__pwui5Date : NaN);
    if ("__pwui5Number" in value) return Number(value.__pwui5Number);
    if ("__pwui5Undefined" in value) return undefined;
    const decoded: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) decoded[key] = deserialize(item);
    return decoded;
  }

  /** The control or object a reference points to; throws if it's gone. */
  function resolveRef(ref: Ref): any {
    if ("handle" in ref) {
      if (!handles.has(ref.handle)) {
        throw new Error(`playwright-ui5: object handle ${ref.handle} is no longer available (page reloaded?)`);
      }
      return handles.get(ref.handle);
    }
    const control = byId(ref.id);
    if (!control) throw new Error(`playwright-ui5: control '${ref.id}' does not exist (anymore)`);
    return control;
  }

  function releaseHandles(handleIds: string[]) {
    for (const handle of handleIds) handles.delete(handle);
  }

  // ---- Control lookup ----

  // byId() and controlFromDom() try the newest UI5 API first; older UI5 versions only have the later ones.

  function byId(id: string): any {
    const ElementClass = modules.Element;
    if (ElementClass && typeof ElementClass.getElementById === "function") return ElementClass.getElementById(id);
    if (ElementClass && ElementClass.registry) return ElementClass.registry.get(id);
    return sap.ui.getCore().byId(id);
  }

  function controlFromDom(element: Element): any {
    const ElementClass = modules.Element;
    if (ElementClass && typeof ElementClass.closestTo === "function") return ElementClass.closestTo(element);
    return win.jQuery(element).control(0);
  }

  interface Match {
    control: any;
    /** DOM element matched by a selector with `interaction`, otherwise null. */
    interactionElement: Element | null;
  }

  /**
   * RecordReplay returns the DOM element it would interact with - by default ("auto") that can be
   * an element of a child control (for example, the growing trigger of a sap.m.Table). Asking for the root
   * element makes the DOM -> control mapping return the matched control itself.
   */
  function withRootInteraction(selector: any): any {
    return selector && typeof selector === "object" ? { ...selector, interaction: "root" } : selector;
  }

  /** The DOM element of `control` that a selector's `interaction` designates; throws a clear error if there is none. */
  async function findInteractionElement(control: any, interaction: unknown): Promise<Element> {
    let element: Element | null = null;
    let reason = "";
    try {
      element = await modules.RecordReplay.findDOMElementByControlSelector({
        selector: { id: control.getId(), interaction }
      });
    } catch (e) {
      reason = errorMessage(e);
    }
    if (!element) {
      const what = typeof interaction === "string" ? interaction : JSON.stringify(interaction);
      throw new Error(
        `playwright-ui5: control ${typeNameOf(control)}#${control.getId()} has no '${what}' element for interaction` +
          (reason ? ` (${reason})` : "")
      );
    }
    return element;
  }

  /** The element for the selector's `interaction`, or null if the selector has none. */
  async function requestedInteractionElement(control: any, selector: any): Promise<Element | null> {
    return selector && selector.interaction ? findInteractionElement(control, selector.interaction) : null;
  }

  /** Polls until a control matches (or the timeout is reached). Returns null if nothing matches. */
  async function findMatch(wireSelector: unknown, timeout: number): Promise<Match | null> {
    await ready;
    const deadline = deadlineFor(timeout);
    const selector = deserialize(wireSelector);
    let lastError: unknown;
    do {
      let control: any;
      try {
        await waitForUI5(Math.max(deadline - Date.now(), 1000));
        const element = await modules.RecordReplay.findDOMElementByControlSelector({
          selector: withRootInteraction(selector)
        });
        control = element && controlFromDom(element);
      } catch (e) {
        lastError = e;
      }
      if (control) {
        // Outside of the retry: a control without the requested element is an error of its own.
        return { control, interactionElement: await requestedInteractionElement(control, selector) };
      }
      await sleep(200);
    } while (Date.now() < deadline);
    // "Not found" errors only mean that nothing matched. Others, for example, of an invalid selector, are reported.
    if (lastError && !/no dom element found|could not find/i.test(errorMessage(lastError))) {
      throw new Error(errorMessage(lastError));
    }
    return null;
  }

  async function findControl(wireSelector: unknown, timeout: number): Promise<ControlDescriptor | null> {
    const match = await findMatch(wireSelector, timeout);
    return match ? toDescriptor(match.control, match.interactionElement) : null;
  }

  async function findControls(wireSelector: unknown, timeout: number): Promise<ControlDescriptor[]> {
    await waitForUI5(timeout);
    const recordReplay = modules.RecordReplay;
    if (typeof recordReplay.findAllDOMElementsByControlSelector !== "function") {
      throw new Error("playwright-ui5: findAll requires UI5 >= 1.80");
    }
    const selector = deserialize(wireSelector);
    const elements: Element[] = await recordReplay.findAllDOMElementsByControlSelector({
      selector: withRootInteraction(selector)
    });
    const seen = new Set<string>();
    const descriptors: ControlDescriptor[] = [];
    for (const element of elements) {
      const control = controlFromDom(element);
      if (control && !seen.has(control.getId())) {
        seen.add(control.getId());
        descriptors.push(toDescriptor(control, await requestedInteractionElement(control, selector)));
      }
    }
    return descriptors;
  }

  async function getControlDescriptor(ref: Ref): Promise<ControlDescriptor> {
    await ready;
    return toDescriptor(resolveRef(ref));
  }

  /** Path of the control's binding context (of the default model or `modelName`), after UI5 is idle. */
  async function getBindingContextPath(
    id: string,
    modelName: string | undefined,
    timeout: number
  ): Promise<string | undefined> {
    await waitForUI5(timeout);
    const context = resolveRef({ id }).getBindingContext(modelName);
    return context ? (context.getPath() as string) : undefined;
  }

  // ---- Chains ----

  /** What a chain step returned, for error messages. */
  function toHop(value: any): Hop {
    if (value === undefined || value === null) return { type: String(value) };
    const hop: Hop = { type: typeNameOf(value) };
    if (modules.Element && value instanceof modules.Element) hop.id = value.getId();
    if (Array.isArray(value)) hop.length = value.length;
    return hop;
  }

  /**
   * wdi5-style index shortcut: `getItems(0)` on a multiple aggregation returns the item at that
   * index (UI5's own getter takes no arguments).
   */
  function aggregationIndex(obj: any, method: string, args: unknown[]): number | undefined {
    if (args.length !== 1 || typeof args[0] !== "number" || !/^get[A-Z]/.test(method)) return undefined;
    if (!obj || typeof obj.getMetadata !== "function") return undefined;
    const metadata = obj.getMetadata();
    const name = method.charAt(3).toLowerCase() + method.slice(4);
    const aggregation =
      typeof metadata.getAllAggregations === "function" ? metadata.getAllAggregations()[name] : undefined;
    return aggregation && aggregation.multiple ? (args[0] as number) : undefined;
  }

  /** Calls one chain step on `current` and returns its (awaited) result. Throws if the call fails. */
  async function callStep(current: any, step: ChainStep): Promise<unknown> {
    const args = deserialize(step.args) as unknown[];
    const fn = current[step.method];
    if (typeof fn !== "function") {
      throw new Error(`'${step.method}' is not a function on ${typeNameOf(current)}`);
    }
    const index = aggregationIndex(current, step.method, args);
    if (index === undefined) return fn.apply(current, args);
    const items = fn.call(current) || [];
    if (index < 0 || index >= items.length) {
      throw new Error(`index ${index} out of range (${step.method}() returned ${items.length} items)`);
    }
    return items[index];
  }

  /**
   * Resolves `start` (a control selector or a reference to a control/object), then calls the
   * steps one after the other on the previous result - all in one round trip. Failures are
   * returned (not thrown) together with what every step returned, so the caller can show them.
   */
  async function runChain(start: ChainStart, steps: ChainStep[], timeout: number): Promise<ChainResult> {
    const hops: Hop[] = [];
    const fail = (failedAt: number, error: string): ChainResult => ({ ok: false, failedAt, error, hops });
    let current: any;
    let interactionElement: Element | null = null;
    try {
      if ("selector" in start) {
        const match = await findMatch(start.selector, timeout);
        if (!match) return { ok: false, notFound: true, failedAt: -1, error: "no control found", hops };
        current = match.control;
        interactionElement = match.interactionElement;
      } else {
        await waitForUI5(timeout);
        current = resolveRef(start.ref);
      }
    } catch (e) {
      return fail(-1, errorMessage(e));
    }
    hops.push(toHop(current));

    for (let i = 0; i < steps.length; i++) {
      if (current === undefined || current === null) {
        return fail(i, `previous step returned ${current}, nothing to call ${steps[i].method}() on`);
      }
      try {
        current = await callStep(current, steps[i]);
      } catch (e) {
        return fail(i, errorMessage(e));
      }
      interactionElement = null;
      hops.push(toHop(current));
    }

    // A control found by a selector with `interaction` keeps the element that it designates.
    const value: Serialized =
      interactionElement && modules.Element && current instanceof modules.Element
        ? { kind: "control", control: toDescriptor(current, interactionElement) }
        : serialize(current);
    return { ok: true, value, hops };
  }

  // ---- Interaction and navigation ----

  async function interact(id: string, options: InteractOptions, timeout: number): Promise<void> {
    await waitForUI5(timeout);
    // Actionability: wait until the control is visible, enabled, not busy and not covered by a
    // popup - like Playwright does for its own actions (RecordReplay alone would press anyway).
    const target = await findControl({ id, interactable: true }, timeout);
    if (!target) {
      const control = byId(id);
      const state = control
        ? `visible=${control.getVisible?.()}, enabled=${control.getEnabled?.()}, busy=${control.getBusy?.()}`
        : "control does not exist";
      throw new Error(
        `playwright-ui5: control '${id}' is not interactable within ${timeout}ms (${state}; or covered by a dialog/popover)`
      );
    }
    await modules.RecordReplay.interactWithControl({
      selector: { id },
      interactionType: options.type,
      enterText: options.text,
      clearTextFirst: !!options.clearTextFirst
    });
  }

  /** The component with the given id, or the only application component with a router. */
  async function findRoutedComponent(componentId: string | undefined): Promise<any> {
    const [Component] = await requireModules(["sap/ui/core/Component"]);
    if (componentId) {
      const component =
        typeof Component.getComponentById === "function"
          ? Component.getComponentById(componentId)
          : Component.get(componentId);
      if (!component) throw new Error(`playwright-ui5: component '${componentId}' does not exist`);
      return component;
    }
    const all: any[] = Component.registry
      ? typeof Component.registry.filter === "function"
        ? Component.registry.filter(() => true)
        : Object.values(Component.registry.all())
      : [];
    const routed = all.filter((c) => typeof c.getRouter === "function" && c.getRouter());
    const apps = routed.filter(
      (c) => typeof c.getManifestEntry === "function" && c.getManifestEntry("/sap.app/type") === "application"
    );
    const candidates = apps.length ? apps : routed;
    if (candidates.length !== 1) {
      throw new Error(
        `playwright-ui5: goTo({ route }) needs a componentId - ${candidates.length} components with a router found` +
          (candidates.length ? `: ${candidates.map((c) => c.getId()).join(", ")}` : "")
      );
    }
    return candidates[0];
  }

  /** Router navigation (`getRouter().navTo`) on the given or the only application component. */
  async function navTo(options: NavToOptions, timeout: number): Promise<void> {
    await waitForUI5(timeout);
    const { route, params, componentId, replace, componentTargetInfo } = options;
    const component = await findRoutedComponent(componentId);
    const router = typeof component.getRouter === "function" ? component.getRouter() : undefined;
    if (!router) throw new Error(`playwright-ui5: component '${component.getId()}' has no router`);
    if (!router.getRoute(route)) {
      // Private, but the only way to list the routes in the error message.
      const known = Object.keys(router._oRoutes || {});
      throw new Error(
        `playwright-ui5: route '${route}' does not exist in component '${component.getId()}'` +
          (known.length ? ` - routes: ${known.join(", ")}` : "")
      );
    }
    router.navTo(route, params || {}, componentTargetInfo, !!replace);
  }

  // ---- Autowait URL filter ----

  // Requests that waiting for UI5 ignores (wdi5's `ignoreAutoWaitUrls`).
  let ignorePatterns: RegExp[] = [];
  let requestPatchesInstalled = false;

  function isIgnoredUrl(url: unknown): boolean {
    const text = String(url);
    return ignorePatterns.some((pattern) => {
      // A global or sticky RegExp continues from its last match in test().
      pattern.lastIndex = 0;
      return pattern.test(text);
    });
  }

  /**
   * Applies the bridge settings: waiting for UI5 ignores requests that match `ignoreAutoWaitUrls`.
   *
   * - XHR: OPA's `_XHRWaiter` skips requests whose `ignored` flag is set when `send()` runs, so our
   *   `open()` wrapper sets it - regardless of the order in which the wrappers were installed.
   * - fetch: OPA's `_fetchWaiter` wraps `window.fetch`; ignored URLs bypass it and go to the
   *   browser's own fetch, saved before UI5 loaded (see the `ui5` fixture).
   */
  async function configure(settings: BridgeSettings): Promise<void> {
    await ready;
    ignorePatterns = settings.ignoreAutoWaitUrls.map((p) => new RegExp(p.source, p.flags));
    if (requestPatchesInstalled || !ignorePatterns.length) return;
    requestPatchesInstalled = true;

    // Load the waiters first so that our wrappers sit outside of theirs.
    await requireModules(["sap/ui/test/autowaiter/_XHRWaiter"]).catch(() => undefined);
    const fetchWaiter = await requireModules(["sap/ui/test/autowaiter/_fetchWaiter"]).catch(() => undefined);

    const originalOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (this: any, method: string, url: string | URL) {
      if (isIgnoredUrl(url)) this.ignored = true;
      // Passes on exactly the given arguments: an explicit undefined `async` would make the request synchronous.
      // eslint-disable-next-line prefer-rest-params
      return (originalOpen as any).apply(this, arguments);
    } as typeof XMLHttpRequest.prototype.open;

    if (fetchWaiter) {
      const nativeFetch = win.__pwui5NativeFetch;
      if (typeof nativeFetch !== "function") {
        console.warn(
          "playwright-ui5: ignoreAutoWaitUrls only applies to XHR in this frame - the browser's fetch was not saved " +
            "(use the `ui5` fixture with the ignoreAutoWaitUrls option)"
        );
        return;
      }
      const waitingFetch = win.fetch;
      win.fetch = function (this: unknown, resource: any, options?: any) {
        const url = resource && typeof resource === "object" && "url" in resource ? resource.url : resource;
        return (isIgnoredUrl(url) ? nativeFetch : waitingFetch).call(window, resource, options);
      };
    }
  }

  // ---- Fiori elements ----

  /** The Fiori elements test library (sap.fe.test), run on top of OPA5. */
  const fe = {
    configKey: undefined as string | undefined,
    log: [] as LogEntry[],
    /** Number of OPA `waitFor` calls (queued actions and checks) since the last reset. */
    queuedCount: 0,

    async init(pages: Record<string, FePageSpec>, options: FeInitOptions) {
      await ready;
      if (fe.configKey === options.configKey) return;
      const types = [...new Set(Object.values(pages).map((page) => page.type))];
      const [Opa5, Opa, ...classes] = await requireModules([
        "sap/ui/test/Opa5",
        "sap/ui/test/Opa",
        ...types.map((type) => "sap/fe/test/" + type)
      ]);
      modules.Opa5 = Opa5;
      modules.Opa = Opa;
      // Every sap.fe.test action and check ends up in Opa.prototype.waitFor (Opa5's waitFor calls it).
      // Counting the calls shows statements that queue nothing, for example `onTable()` alone.
      if (!Opa.prototype.waitFor.__pwui5Counted) {
        const waitFor = Opa.prototype.waitFor;
        const counted = function (this: unknown, ...args: unknown[]) {
          fe.queuedCount++;
          return waitFor.apply(this, args);
        };
        counted.__pwui5Counted = true;
        Opa.prototype.waitFor = counted;
      }
      const classByType: Record<string, any> = {};
      types.forEach((type, i) => (classByType[type] = classes[i]));

      const pageObjects: Record<string, unknown> = {};
      for (const [name, spec] of Object.entries(pages)) {
        const PageClass = classByType[spec.type];
        pageObjects[name] = spec.type === "Shell" ? new PageClass() : new PageClass(spec.definition);
      }
      Opa5.createPageObjects(pageObjects);
      Opa.extendConfig({
        // OPA counts in seconds; 0 means no limit there too.
        timeout: options.timeout === 0 ? 0 : Math.max(1, Math.ceil(options.timeout / 1000)),
        pollingInterval: 200,
        autoWait: true
      });

      // Outside of QUnit there is no Opa5.assert; sap.fe.test reports every check through it.
      const record = (ok: unknown, message: unknown) =>
        fe.log.push({ ok: !!ok, message: message === undefined ? "" : String(message) });
      Opa5.assert = {
        ok: (value: unknown, message?: string) => record(value, message),
        notOk: (value: unknown, message?: string) => record(!value, message),
        // Loose equality on purpose: QUnit's equal() and notEqual() compare with == and !=.
        equal: (actual: unknown, expected: unknown, message?: string) => record(actual == expected, message),
        notEqual: (actual: unknown, expected: unknown, message?: string) => record(actual != expected, message),
        strictEqual: (actual: unknown, expected: unknown, message?: string) => record(actual === expected, message),
        notStrictEqual: (actual: unknown, expected: unknown, message?: string) => record(actual !== expected, message),
        deepEqual: (actual: unknown, expected: unknown, message?: string) =>
          record(JSON.stringify(actual) === JSON.stringify(expected), message),
        propEqual: (actual: unknown, expected: unknown, message?: string) =>
          record(JSON.stringify(actual) === JSON.stringify(expected), message),
        expect: () => undefined,
        step: (message: string) => record(true, message)
      };
      fe.configKey = options.configKey;
    },

    /** Runs a `Given` / `When` / `Then` statement and waits until OPA's queue is empty. */
    async runStatement(kind: "given" | "when" | "then", steps: FeStep[]): Promise<FeRunResult> {
      await ready;
      const Opa = modules.Opa;
      if (!Opa || !fe.configKey) throw new Error("playwright-ui5: fe.init() has not been executed in this frame");
      fe.log = [];
      fe.queuedCount = 0;
      const root =
        kind === "given" ? Opa.config.arrangements : kind === "when" ? Opa.config.actions : Opa.config.assertions;

      let current: any = root;
      let thisArg: any = undefined;
      const path: string[] = [];
      for (const step of steps) {
        if ("property" in step) {
          path.push(step.property);
          thisArg = current;
          current = current === null || current === undefined ? undefined : current[step.property];
          if (current === undefined) {
            return { ok: false, error: `'${path.join(".")}' is not defined on ${kind}`, log: fe.log };
          }
        } else {
          if (typeof current !== "function") {
            return { ok: false, error: `'${path.join(".")}' is not a function`, log: fe.log };
          }
          try {
            current = current.apply(thisArg, deserialize(step.args));
          } catch (e) {
            Opa.stopQueue();
            return { ok: false, error: errorMessage(e), log: fe.log };
          }
          thisArg = undefined;
        }
      }
      if (fe.queuedCount === 0) return { ok: false, empty: true, log: fe.log };

      try {
        await new Promise<void>((resolve, reject) => {
          Opa.emptyQueue().done(resolve).fail(reject);
        });
      } catch (e) {
        try {
          Opa.stopQueue();
        } catch {
          // queue already stopped
        }
        return { ok: false, error: errorMessage(e), log: fe.log };
      }
      const failed = fe.log.find((entry) => !entry.ok);
      if (failed) return { ok: false, error: failed.message, log: fe.log };
      return { ok: true, log: fe.log };
    }
  };

  // ---- Exposed API ----

  win.__pwui5 = {
    bridgeVersion: BRIDGE_VERSION,
    ready,
    ui5Version: () => (sap.ui && sap.ui.version) || "unknown",
    waitForUI5,
    findControl,
    findControls,
    getControlDescriptor,
    getBindingContextPath,
    runChain,
    navTo,
    configure,
    interact,
    releaseHandles,
    serialize,
    deserialize,
    resolveRef,
    byId,
    fe
  };
})();
