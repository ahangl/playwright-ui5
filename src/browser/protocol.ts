// Messages between Node and the browser bridge (`src/browser/bridge.ts`). Types only: both sides
// import this file with `import type`, so nothing of it ends up in the bridge bundle.
//
// Arguments that JSON can't carry are wrapped in markers (see `encodeForBrowser`):
// `{ __pwui5RegExp: { source, flags } }`, `{ __pwui5Date: iso | null }`, `{ __pwui5Number: "NaN" }`,
// `{ __pwui5Undefined: 1 }` and `{ __pwui5Ref: Ref }`.

/** A control as Node sees it. */
export interface ControlDescriptor {
  id: string;
  className: string;
  /** Id of the control's root DOM element, or of the element a selector's `interaction` designates. */
  domRefId: string | null;
  methods: string[];
}

/** Reference to a browser-side control (by id) or any other object (by handle). */
export type Ref = { id: string } | { handle: string };

/** A value returned by the bridge. UI5 objects stay in the browser and are sent as references. */
export type Serialized =
  | { kind: "undefined" }
  | { kind: "value"; value: unknown }
  | { kind: "date"; iso: string }
  | { kind: "array"; items: Serialized[] }
  | { kind: "control"; control: ControlDescriptor }
  | { kind: "object"; handle: string; className: string; methods: string[] };

/** Where a chain starts: a control selector or a reference to a control or object. */
export type ChainStart = { selector: unknown } | { ref: Ref };

/** A method call of a chain. */
export interface ChainStep {
  method: string;
  args: unknown[];
}

/** What the start or a step of a chain returned, for error messages. */
export interface Hop {
  type: string;
  id?: string;
  length?: number;
}

/** Result of `__pwui5.runChain`. Failures are returned, not thrown, together with the hops so far. */
export type ChainResult =
  | {
      ok: true;
      value: Serialized;
      /** One entry for the start and each step. */
      hops: Hop[];
    }
  | {
      ok: false;
      /** Index of the failing step; -1 when resolving the start failed. */
      failedAt: number;
      /** No control matched the start selector. */
      notFound?: boolean;
      error: string;
      /** One entry for the start and each step that ran successfully. */
      hops: Hop[];
    };

/** Options of `__pwui5.interact`. */
export interface InteractOptions {
  type: "PRESS" | "ENTER_TEXT";
  text?: string;
  /** Default: `false`. */
  clearTextFirst?: boolean;
}

/** Options of `__pwui5.navTo`: the target of a router navigation. */
export interface NavToOptions {
  route: string;
  params?: Record<string, unknown>;
  /** Default: the only application component with a router. */
  componentId?: string;
  replace?: boolean;
  componentTargetInfo?: Record<string, unknown>;
}

/** Settings of `__pwui5.configure`. */
export interface BridgeSettings {
  ignoreAutoWaitUrls: Array<{ source: string; flags: string }>;
}

/** A page object for `__pwui5.fe.init`: the sap.fe.test class and its constructor settings. */
export interface FePageSpec {
  type: string;
  definition?: unknown;
}

/** Options of `__pwui5.fe.init`. */
export interface FeInitOptions {
  /** Timeout in ms per statement. `0` means no limit. */
  timeout: number;
  /** Identifies the pages and timeout; `fe.init` skips the setup if it's unchanged. */
  configKey: string;
}

/** A step of a Fiori elements statement: a property access or a call. */
export type FeStep = { property: string } | { args: unknown[] };

/** A check that sap.fe.test reported through `Opa5.assert`. */
export interface LogEntry {
  ok: boolean;
  message: string;
}

/** Result of `__pwui5.fe.runStatement`. */
export interface FeRunResult {
  ok: boolean;
  /** The statement queued no OPA action or check. */
  empty?: boolean;
  error?: string;
  log: LogEntry[];
}
