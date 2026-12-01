---
description: "How the browser bridge in src/browser/bridge.ts works: its constraints, the wire protocol, versioning, waiting for UI5, finding controls, running chains, actions, ignored requests, and handles."
search: false
sources:
  - src/browser/bridge.ts
  - src/browser/protocol.ts
---

# Browser bridge

`src/browser/bridge.ts` is the only code that runs in the browser. Once injected, it's `window.__pwui5`. Every UI5 operation of the Node.js side goes through it.

## Constraints

- **Imports are type-only.** The build bundles the file on its own into an IIFE and sends it to the browser as a string. It may import only types, from `src/browser/protocol.ts`. `tsconfig.browser.json` checks it without Node.js types, so `process` or `require` are errors there.
- **ES2019.** It must run in every browser that UI5 supports.
- **UI5 is untyped here.** `declare const sap: any`, so the file disables `no-explicit-any`.
- **Several UI5 versions.** Helpers such as `byId()`, `controlFromDom()`, and `whenCoreReady()` try the modern API first and fall back to older ones. Keep the fallbacks when you touch them.
- **No hidden state in the app.** Private state (loaded modules, handles, the method cache) lives in the IIFE's closure.

## Wire protocol

`src/browser/protocol.ts` declares every type that crosses the boundary. Both sides import it with `import type`.

Results from the browser are `Serialized` values, tagged by `kind`:

| `kind`      | Meaning                                                                                   |
| ----------- | ----------------------------------------------------------------------------------------- |
| `undefined` | `undefined`, and also functions and symbols, which can't be sent.                         |
| `value`     | A JSON value.                                                                             |
| `date`      | A `Date`, as an ISO string.                                                               |
| `array`     | Entries serialized one by one, so controls inside arrays survive.                         |
| `control`   | A `ControlDescriptor`: `id`, `className`, `domRefId`, and `methods`.                      |
| `object`    | Any other object, stored in the browser under a handle: `handle`, `className`, `methods`. |

Arguments from Node.js use markers that `encodeForBrowser()` creates and `deserialize()` reverses: `__pwui5RegExp`, `__pwui5Date`, `__pwui5Number` (for `NaN` and infinities), `__pwui5Undefined` (inside arrays), and `__pwui5Ref` (a control id or a handle).

`methods` is the list of callable methods on the prototype chain, without `constructor`, names that start with `_`, and `then`. Hiding `then` matters: a remote object with a `then` method would behave like a promise when awaited.

## Versioning

The bridge installs itself only if `window.__pwui5` is missing or has another `bridgeVersion`. A different version is replaced, for example when two test projects use different package versions in one browser.

**Bump `BRIDGE_VERSION` when `protocol.ts` or the members of `window.__pwui5` change.** The bridge protocol is internal, so you can change it freely, but a stale bridge with the same version would be reused.

The bridge also doesn't install itself in a document without UI5. That happens when the frame navigated after Node.js found UI5. A bridge installed then would keep a rejected `ready` promise. `ensureBridge()` starts over in the new document instead.

## Wait until UI5 is idle

`waitForUI5()` calls `RecordReplay.waitForUI5()`, which polls UI5's pending requests, timers, promises, navigation, and rendering. RecordReplay needs a positive timeout, so `toRecordReplayTimeout()` turns `0` (no limit) into a very large number. Every public bridge function awaits `ready`, and every function that reads or changes the app waits until UI5 is idle first.

## Find controls

- **`withRootInteraction()`.** For some controls, RecordReplay returns the DOM element of a child control, such as a table's **More** button. Mapping that element back would return the wrong control, so the bridge always asks for `interaction: "root"` and finds the requested `interaction` element itself afterward.
- **`findMatch()`** polls every 200 ms until a control matches or the time is up. "Not found" errors from RecordReplay mean "keep trying". Any other error, such as an invalid selector, is rethrown at the end, so a typo doesn't look like a timeout.
- **`findControls()`** waits until UI5 is idle once, then returns all current matches, without duplicates. It doesn't wait for matches to appear. `toHaveUI5Count()` does the waiting.

## Run a chain

`runChain(start, steps, timeout)` resolves the start (a selector or a `Ref`), then calls each step on the result of the previous one and awaits promises. For error messages, it records a hop (the type and id or length) for each step.

- **Failures are returned, not thrown.** `ChainResult` has `ok: false`, `failedAt` (`-1` for the start), `error`, and the hops so far, so Node.js can show which steps succeeded. A missing control returns `notFound: true`.
- **Index shortcut.** `getItems(0)` calls `getItems()` and picks the entry, like wdi5. It applies only if the control's metadata has a multiple aggregation of that name (`aggregationIndex()`), so real methods that take a number keep working.

## Actions

`interact(id, options, timeout)` first finds the control with `interactable: true`. RecordReplay then matches only controls that are visible, enabled, not busy, and not covered by a dialog, like Playwright's actionability checks. RecordReplay alone would press a disabled button. If the control doesn't become interactable in time, the error shows its state. Then `RecordReplay.interactWithControl()` presses or enters text with OPA's `Press` and `EnterText` actions, which fire the right UI5 events.

`navTo()` implements `ui5.goTo({ route })`: it finds the routed component (by `componentId`, or the only application component), checks that the route exists, and calls `router.navTo()`. Its errors list the components or routes that exist.

## Ignored requests

Long polling or push channels keep a request open forever, so UI5 never becomes idle. `configure()` applies `ignoreAutoWaitUrls`:

- **XHR.** OPA's XHR waiter skips requests with `ignored = true`. The bridge wraps `XMLHttpRequest.prototype.open` and sets that flag for matching URLs.
- **fetch.** OPA replaces `window.fetch` with a tracking version. To bypass it, the bridge needs the original `fetch`, which the `ui5` fixture saved before UI5 loaded. The bridge then sends ignored URLs to the original and everything else to OPA's version. Without the saved `fetch`, only XHR is covered, and the bridge logs a warning.

Requests that started before `configure()` ran are still waited for.

## Handles

Non-control objects, such as binding contexts, live in a `Map` under handle ids until the page reloads or Node.js calls `releaseHandles()` (`UI5Object.release()`). There's no automatic cleanup, so a long test that creates many remote objects keeps them in browser memory.

## Debug the bridge

In a paused test (`await page.pause()`), select the app frame in the browser DevTools and call the bridge directly, for example:

```js
await __pwui5.findControl({ controlType: "sap.m.Button" }, 1000);
```

The `fe` member is explained in [Fiori elements](./fiori-elements.md#in-the-browser).
