---
description: "How one playwright-ui5 call travels from the test to the browser and back: fixtures, options, the UI5 class, app frame detection, and bridge injection."
search: false
sources:
  - src/fixtures.ts
  - src/config.ts
  - src/ui5.ts
  - src/frame/resolveAppFrame.ts
  - src/frame/probe.ts
  - src/bridge/inject.ts
---

# Request flow

This page follows one call through the code, then explains the two hard parts on the way: finding the app frame and injecting the bridge.

## The path of one call

```ts
const text = await ui5.control<Button>({ controlType: "sap.m.Button", properties: { text: "Go" } }).getText();
```

1. **Fixture.** `src/fixtures.ts` creates `new UI5(page, ui5Options, baseURL)`. Nothing happens in the browser yet.
2. **Record.** `UI5.control()` calls `createChain()` with the source `{ selector }` and `new Error()`, which captures the test line for later errors. `.getText()` returns a new chain with one more step. Still nothing runs.
3. **Run.** `await` reads `then`, which starts `runChainAsStep()`: one report step around `runChain()`.
4. **Frame.** `runChain()` resolves the source through `UI5.context()`, which returns the cached app frame, or detects it again ([Find the app frame](#find-the-app-frame)).
5. **Bridge.** `ensureBridge()` injects the bridge into that frame if it isn't there ([Inject the bridge](#inject-the-bridge)).
6. **Call.** `callBridge(frame, "runChain", ...)` runs one `frame.evaluate()`. In the browser, the bridge waits until UI5 is idle, finds the control, calls `getText()`, and returns `{ ok: true, value: { kind: "value", value: "Go" }, hops }`.
7. **Decode.** `decodeFromBrowser()` turns the result into `"Go"`. A control in the result would become a new remote control. On failure, `runChain()` builds a message from the hops and throws it with `errorAt()` at the test line.

The other entry points follow the same path. `press()` and `enterText()` call the bridge's `interact()`. `ui5.controls()` calls `findControls()`. `expect` matchers rerun a chain until it matches. Fiori elements statements call `fe.runStatement()`. Only `login()` doesn't use the bridge.

## Fixtures and options

- The `ui5` fixture does one thing besides `new UI5()`: if `ignoreAutoWaitUrls` is set, it registers an init script that saves the browser's original `fetch` as `window.__pwui5NativeFetch` before UI5 wraps it. The bridge needs it to skip OPA's request tracking ([Browser bridge](./bridge.md#ignored-requests)). That's why `ignoreAutoWaitUrls` covers `fetch` only with the fixture, and only XHR with `new UI5()`.
- `fe` depends on `ui5`, so both share one frame cache and one set of options.
- `resolveOptions()` fills defaults with `??`, so only `undefined` falls back. After that, the code works with `ResolvedUI5Options` and never checks for missing options.
- A timeout of `0` means no limit everywhere, like in Playwright. Use `deadlineFor()` from `src/util/time.ts` for deadlines, and fall back to a default only for `undefined`.
- `loadTimeout()` lets the `goTo()` timeout extend the time for the app to load, but never shorten `waitForUI5Timeout`.

## The `UI5` class

`UI5` is a thin layer: most methods find the app frame, call the bridge, and wrap the result in a step.

- **`ui5.shell`** is a second `UI5` instance with `appFrame: "main"`, created on first access. It reaches controls in the launchpad or Work Zone header while `ui5` stays in the app iframe.
- **`goTo()`** has three modes: a router target (`{ route }`) calls the bridge's `navTo()`, a hash (`"#..."`) is resolved against the current URL or `baseURL`, and anything else goes to `page.goto()`. After a URL navigation, it resets the frame cache. The inner `waitForUI5()` runs in `withoutSteps()`, so the report shows one step.
- **`exec(fn, ...args)`** sends `fn.toString()` wrapped in code that calls the bridge's `deserialize()` and `serialize()`. That's why `fn` can't use variables from the test, and why arguments keep dates, `NaN`, and remote controls. Playwright evaluates the string through the debugging protocol, so the page's Content Security Policy doesn't block it.
- **`control()`, `controls()`, `press()`, and `enterText()`** create chains. See [Controls and chains](./controls-and-chains.md).

## Find the app frame

The app can run in the main frame (standalone app, FLP sandbox, on-premise launchpad) or in an iframe (Work Zone, custom host pages). In Work Zone, the iframe exists before UI5 has loaded in it, while the shell in the main frame already runs UI5. Picking "the first frame with UI5" would therefore pick the shell.

`resolveAppFrame()` handles `appFrame: "main"` (no detection) and CSS selectors (wait for that iframe). For `"auto"`, it polls every 250 ms:

1. A visible launchpad app iframe (`launchpadIframeSelector`): return it, even if UI5 is still loading there.
2. Another visible child frame that runs UI5: return it.
3. The main frame runs UI5 without a launchpad: return the main frame.
4. The main frame runs a launchpad: ask its `AppLifeCycle` service which app is open. An app embedded in the main window, or the home page, returns the main frame. Otherwise an app is still opening, so keep looking.
5. Timeout: throw an error that lists what the search found, and suggest setting `appFrame`.

Iframes come first on purpose. Don't reorder the checks.

`UI5` caches the frame, and `isAppFrameStillValid()` checks it before every operation. It's invalid when it's detached, hidden, no longer runs UI5, or when the main frame was chosen and an app iframe has opened since. That costs a few `evaluate()` calls per operation, but tests never have to say when the app frame changes.

`probe()` gives up after 2 seconds and reports nothing found. An evaluation in a document that the frame is leaving can hang, and giving up lets the next poll try the new document.

## Inject the bridge

`ensureBridge(frame, timeout)`:

1. Probes the frame. If `window.__pwui5` exists, it's done.
2. Otherwise, it waits until `sap.ui.require` exists, probing the frame's current document every 250 ms, so the wait survives navigations such as an iframe's first `about:blank` document.
3. Evaluates the embedded bridge source ([Build](./build.md#the-bridge-as-a-string)), then awaits `window.__pwui5.ready`.
4. Applies the page's bridge settings (`ignoreAutoWaitUrls`). `UI5` stores them per `Page` in a `WeakMap`, so frames that appear later get them too.

If the frame navigates during the injection, `ensureBridge()` starts over in the new document until its deadline.

Every call of a bridge function goes through `callBridge(frame, method, args, timeout)`, except the code that `exec()` generates:

- Dotted names such as `"fe.runStatement"` reach nested members.
- **It heals after reloads.** A reload discards `window.__pwui5`. The call then returns a sentinel value, and `callBridge()` injects the bridge and tries once more.
- `toNodeError()` strips Playwright's `frame.evaluate:` prefix and the minified browser stack, and creates a new Node.js error with a cleaned stack.
