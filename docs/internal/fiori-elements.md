---
description: "How playwright-ui5 runs SAP's sap.fe.test from Node.js: statements recorded with proxies, replayed on OPA in the bridge, readable OPA errors, and the typed Given, When, and Then chains."
search: false
sources:
  - src/fe/FioriElements.ts
  - src/fe/messages.ts
  - src/fe/types.ts
  - src/browser/bridge.ts
---

# Fiori elements

The `fe` fixture runs SAP's `sap.fe.test` inside the page, unchanged. The package doesn't reimplement any action or check. Node.js records a statement, sends it to the browser, and the bridge replays it on OPA's page objects.

## Record a statement

`fe.init(pages)` checks each page config (exactly one key: `ListReport`, `ObjectPage`, or `Shell`) and returns `{ Given, When, Then }`. It doesn't touch the browser.

- **The root proxy** handles the page name. An unknown name throws right away and lists the configured pages. A known name captures `new Error()` for error locations.
- **The statement proxy** records each property access as `{ property }` and each call as `{ args }`, as `FeStep` entries. It's a proxy over a function, because only a function proxy has the `apply` trap.

So `When.onTheMainPage.onFilterBar().iExecuteSearch()` becomes:

```ts
[
  { property: "onTheMainPage" },
  { property: "onFilterBar" },
  { args: [] },
  { property: "iExecuteSearch" },
  { args: [] }
];
```

`await` reads `then`, which calls `runStatement()`.

## Run a statement

`runStatement()` in `src/fe/FioriElements.ts`:

1. **Fails early if the statement doesn't end with a call**, such as `...onTable()` or `....and`. Such a statement would queue nothing and pass without checking anything.
2. **Picks the frame.** `Shell` pages run in the top-level frame, all others in the app frame. If both are the same frame, all page objects are created there.
3. **Creates the page objects** with the bridge's `fe.init()`. A `configKey` (the pages plus the timeout) makes repeated calls free. A new app iframe has an empty key, so the page objects are created again there.
4. **Runs the statement** with the bridge's `fe.runStatement()`.
5. **Fails if nothing was queued** (`empty`), with a message that names the accessor, for example "`onTable()` only selects a part of the page".
6. **Waits after `Given` and `When`** until UI5 is idle, if `waitAfter` is on. OPA waits before each action, not after the last one, so without this a `When ... iSave()` returns while the save request is still running.

### In the browser

`fe.init()` loads OPA and the `sap/fe/test` classes, creates the page objects with `Opa5.createPageObjects()`, and sets OPA's timeout and polling. It also sets up two things that OPA normally gets from QUnit or doesn't need:

- **A counter on `Opa.prototype.waitFor`.** Every `sap.fe.test` action and check ends in `waitFor`, so a count of `0` means the statement queued nothing.
- **A minimal `Opa5.assert`.** `sap.fe.test` reports checks through QUnit's `assert`, which doesn't exist here. The replacement collects `{ ok, message }` entries in a log. Its `deepEqual()` compares with `JSON.stringify`, so key order matters.

`fe.runStatement(kind, steps)` replays the steps on `Opa.config.arrangements`, `actions`, or `assertions`. That only queues OPA work. Then it runs `Opa.emptyQueue()`. On failure, it calls `Opa.stopQueue()`, so the next statement starts with an empty queue. A failed `assert` entry also fails the statement, because some checks report through `assert` instead of failing the `waitFor`.

Each statement is one complete OPA run. A failure doesn't affect the next statement.

## Error messages

`src/fe/messages.ts` holds pure functions, so unit tests cover them:

- `tidyOpaError()` removes OPA's `Callstack:` section and browser stack lines. Playwright would otherwise read them as the Node.js stack and lose the source snippet in the report. It also collapses repeated lines.
- `failureMessage()` adds the last OPA log entries and the frame URL. `describeFrameUrl()` drops the query string, which can contain tokens.

## Types

`src/fe/types.ts` builds typed chains from SAP's `sap/fe/test` typings when `@sapui5/types` is installed, and untyped chains when it isn't.

- Without `@sapui5/types`, the imports resolve to `any` (the build adds `// @ts-ignore` to them, see [Build](./build.md#optional-sapui5-types)). `any` spreads through generics, so the check `0 extends 1 & X` happens up front and switches to `UntypedFioriElementsChain`.
- `Next<T, R>` keeps the chain on the same API object when SAP declares a method's return type as `object`.
- `ChainMethod` keeps up to four overloads, for methods such as `iChangeRow`.
- `OnTableMethod` makes the `onTable()` argument optional, because SAP's typings before 1.150 require it. It rejects `{}`, which would build an invalid table id.

`test/types/fe-on-table.ts` compiles with and without `@sapui5/types`.

## Limits

- Only Fiori elements V4. V2 apps don't have `sap.fe.test`.
- Custom actions and assertions on page objects (OPA's additional page definitions) aren't supported.
- `sap.fe.test` actions don't always behave like a user. `test/e2e/fe-valuehelp.spec.ts` documents a case and a workaround with the control API.
