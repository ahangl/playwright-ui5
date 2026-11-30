import type { Frame } from "@playwright/test";
import { callBridge, ensureBridge } from "../bridge/inject";
import type { FeInitOptions, FePageSpec, FeRunResult, FeStep } from "../browser/protocol";
import { encodeArgs } from "../control/encode";
import type { UI5 } from "../ui5";
import { errorAt } from "../util/stack";
import { step } from "../util/step";
import { describeSteps, emptyStatementMessage, failureMessage, missingCallMessage } from "./messages";
import type { FioriElementsJourney, FioriElementsKind, FioriElementsPages } from "./types";

/** Options of {@link FioriElements.init}. */
export interface FioriElementsInitOptions {
  /** Timeout in ms per statement. `0` means no limit. Default: `ui5Options.feTimeout` (30000). */
  timeout?: number;
  /**
   * Whether a `Given` / `When` statement waits until UI5 is idle after its last action.
   * Default: `ui5Options.feWaitAfter` (`true`).
   */
  waitAfter?: boolean;
}

const KIND_LABEL: Record<FioriElementsKind, string> = { given: "Given", when: "When", then: "Then" };

const PAGE_TYPES = ["ListReport", "ObjectPage", "Shell"];

/** The sap.fe.test page class of a page config, for example, `"ListReport"`. */
function pageTypeOf(config: FioriElementsPages[string]): string {
  const keys = Object.keys(config);
  if (keys.length !== 1 || !PAGE_TYPES.includes(keys[0])) {
    throw new Error(
      `playwright-ui5: invalid page config ${JSON.stringify(config)} - expected { ListReport | ObjectPage | Shell: {...} }`
    );
  }
  return keys[0];
}

/**
 * Facade for the SAP Fiori elements V4 test library (`sap.fe.test`), executed inside the running
 * application (the `fe` fixture).
 *
 * @example
 * const { When, Then } = fe.init({
 *   onTheMainPage: { ListReport: { appId: "my.app", componentId: "BooksList", contextPath: "/Books" } },
 * });
 * await When.onTheMainPage.onFilterBar().iChangeSearchField("Poe").and.iExecuteSearch();
 * await Then.onTheMainPage.onTable().iCheckRows({}, 2);
 */
export class FioriElements {
  constructor(private readonly ui5: UI5) {}

  /**
   * Declares the page objects and returns typed `Given`/`When`/`Then` roots. Nothing happens in the
   * browser until a statement is awaited; page objects are (re-)created lazily in whichever frame
   * the statement runs in (Shell pages run in the launchpad frame, all others in the app frame).
   */
  init<const P extends FioriElementsPages>(pages: P, options: FioriElementsInitOptions = {}): FioriElementsJourney<P> {
    const pageTypes: Record<string, string> = {};
    for (const [name, config] of Object.entries(pages)) pageTypes[name] = pageTypeOf(config);
    const journey = new Journey(
      this.ui5,
      pages,
      pageTypes,
      options.timeout ?? this.ui5.options.feTimeout,
      options.waitAfter ?? this.ui5.options.feWaitAfter
    );
    // The roots are proxies; FioriElementsJourney<P> describes the statements they record.
    return {
      Given: journey.rootProxy("given"),
      When: journey.rootProxy("when"),
      Then: journey.rootProxy("then")
    } as unknown as FioriElementsJourney<P>;
  }
}

class Journey {
  constructor(
    private readonly ui5: UI5,
    private readonly pages: FioriElementsPages,
    private readonly pageTypes: Record<string, string>,
    private readonly timeout: number,
    private readonly waitAfter: boolean
  ) {}

  /** `Given`, `When`, or `Then`: a page name starts a statement. */
  rootProxy(kind: FioriElementsKind): object {
    return new Proxy(
      {},
      {
        get: (_target, prop) => {
          if (typeof prop !== "string" || prop === "then") return undefined;
          if (!(prop in this.pages)) {
            throw new Error(
              `playwright-ui5: unknown page '${prop}' - configured pages: ${Object.keys(this.pages).join(", ")}`
            );
          }
          // Capture the caller's stack now (synchronously), so errors point at the test line.
          const site = new Error();
          return this.statementProxy(kind, prop, [{ property: prop }], site);
        }
      }
    );
  }

  /** Records property accesses and calls; awaiting it runs the statement. */
  private statementProxy(kind: FioriElementsKind, pageName: string, steps: FeStep[], site: Error): unknown {
    const callable = function () {};
    return new Proxy(callable, {
      get: (_target, prop) => {
        if (prop === "then") {
          return (onFulfilled?: (value: void) => unknown, onRejected?: (e: unknown) => unknown) =>
            this.runStatement(kind, pageName, steps, site).then(onFulfilled, onRejected);
        }
        if (typeof prop !== "string") return undefined;
        return this.statementProxy(kind, pageName, [...steps, { property: prop }], site);
      },
      apply: (_target, _thisArg, args: unknown[]) => this.statementProxy(kind, pageName, [...steps, { args }], site)
    });
  }

  /** The frame for a statement on `pageName`, and the page objects to create there. */
  private async frameAndPagesFor(pageName: string): Promise<{ frame: Frame; pages: Record<string, FePageSpec> }> {
    const isShell = this.pageTypes[pageName] === "Shell";
    const appFrame = await this.ui5.appFrame();
    const frame = isShell ? this.ui5.shellFrame() : appFrame;
    const sameFrame = frame === appFrame && frame === this.ui5.shellFrame();
    const pages: Record<string, FePageSpec> = {};
    for (const [name, config] of Object.entries(this.pages)) {
      const type = this.pageTypes[name];
      if (sameFrame || (type === "Shell") === isShell) {
        // pageTypeOf() checked that `type` is the config's only key.
        pages[name] = { type, definition: (config as Record<string, unknown>)[type] };
      }
    }
    return { frame, pages };
  }

  private async runStatement(kind: FioriElementsKind, pageName: string, steps: FeStep[], site: Error): Promise<void> {
    const title = `${KIND_LABEL[kind]} ${describeSteps(steps)}`;
    // Every statement proxy is thenable. Without a final call (`...iCheckRows` or a trailing `.and`),
    // nothing would be queued in OPA and the statement would pass without checking anything.
    const last = steps[steps.length - 1];
    if ("property" in last) throw errorAt(missingCallMessage(title, steps, last.property), site);
    await step(
      title,
      async () => {
        const { frame, pages } = await this.frameAndPagesFor(pageName);
        const timeout = this.ui5.options.waitForUI5Timeout;
        await ensureBridge(frame, timeout);
        const initOptions: FeInitOptions = {
          timeout: this.timeout,
          configKey: JSON.stringify(pages) + "|" + this.timeout
        };
        await callBridge(frame, "fe.init", [pages, initOptions], timeout);
        const wireSteps = steps.map((call) => ("args" in call ? { args: encodeArgs(call.args) } : call));
        const result = await callBridge<FeRunResult>(frame, "fe.runStatement", [kind, wireSteps], timeout);
        if (result.empty) throw errorAt(emptyStatementMessage(kind, title, steps), site);
        if (!result.ok) {
          const where = { topLevel: frame === this.ui5.shellFrame(), url: frame.url() };
          throw errorAt(failureMessage(title, result, where), site);
        }
        // OPA's autoWait waits before each action, not after the last one: the statement would return
        // while, for example, a save or a navigation is still running. Skip it if the action removed the frame.
        if (kind !== "then" && this.waitAfter && !frame.isDetached()) {
          await callBridge(frame, "waitForUI5", [timeout], timeout);
        }
      },
      site
    );
  }
}
