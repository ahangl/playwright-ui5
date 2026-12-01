# @ahangl/playwright-ui5

## 1.2.0

### Minor Changes

- 2254cd6: `ui5.resetAppFrame()` is the new name of `ui5.resetFrame()`, and the `toHaveUI5BindingContextPath()` matcher is the new name of `toHaveUI5BindingPath()`, which matches `getBindingContextPath()`. The old names still work but are deprecated, and may be removed in the next major version.
  
  The browser bridge that the library injects into the app frame uses a new internal message format (bridge version 2). This doesn't change how you use the library. If your `exec()` callbacks call `window.__pwui5` directly, only `byId()` keeps its name.
- 3cb8a38: `ias({ skipPasswordlessSetup: true })` now sets the opt-out cookie of the SAP IAS passwordless setup page. Before, Playwright rejected the cookie and the error was ignored, so the option never worked. The option is now off by default, like wdi5's `disableBiometricAuthentication`. Logins without the option behave as before, because the cookie was never set. If the cookie can't be set, a warning is logged.
  
  `press({ native: true })` now passes the control's timeout to the click. A click on a covered element fails after `waitForUI5Timeout` (or the control's own `timeout`) instead of at the test timeout.
  
  The `timeout` of `ui5.goTo()` now also covers finding the app frame and loading UI5 and the bridge in it, when it's `0` or larger than `waitForUI5Timeout`. Apps that start slowly no longer need a larger `waitForUI5Timeout` for every call.
  
  Awaited results of typed controls now keep `null`, `undefined`, and primitive members of the UI5 return type. For example, `await row.getBindingContext()` is `RemoteObject<Context> | null | undefined` instead of `RemoteObject<Context>`, and `await button.getTooltip()` is `string | RemoteControl<TooltipBase> | null`. Code that uses such a result directly may need `?.` or `!`. Chains like `row.getBindingContext().getPath()` are unchanged.
  
  `enterText(text, { clearTextFirst: false })` has no effect, because UI5's `RecordReplay.interactWithControl()` doesn't pass the option on. The docs now list it under known limitations.

### Patch Changes

- 0e706af: Waiting for UI5 in a frame now checks the frame's current document every 250 ms instead of using a single in-page wait. This addresses a suspected cause of `ui5.goTo("#<intent>")` from a launchpad home page failing with `UI5 was not found in frame '…'` although the app had loaded: the app iframe was still on its initial `about:blank` document when the wait started. A frame that's detached during the wait fails at once with a clear error.
  
  When the frame navigates while the bridge is being injected, the injection now starts over in the new document instead of failing with `Execution context was destroyed`.
  
  Injecting the bridge into a frame now has its own limit of `waitForUI5Timeout`, counted from when UI5 is found, and fails with `the bridge in frame '…' wasn't ready within …ms`. Before, an app whose UI5 never finished starting, for example because its UI5 files failed to load, made the call wait until the test timeout.

## 1.1.0

### Minor Changes

- 9a82796: `enterText()` and `ui5.enterText()` take a `mask` option. With `{ mask: true }`, step titles and error messages show `"***"` instead of the entered text, for example, for passwords. Playwright traces still contain the text.

### Patch Changes

- 97b124f: `control.getBindingContextPath()` now works like the other control methods:
  
  - It waits until UI5 is idle, so it no longer returns the old path right after an action.
  - It works after a page reload instead of failing with `TypeError: Cannot read properties of undefined`.
  - Its errors point at the test line.
  
  If the control no longer exists, it now throws `control '...' does not exist (anymore)` instead of returning `undefined`.
- 337e471: ESM projects that resolve types with `moduleResolution` `node16`, `nodenext`, or `bundler` now get `dist/index.d.mts`, the declaration file for the ESM build, instead of the CommonJS one.
- 0af8880: `ui5.exec()` and `control.exec()` now pass dates, `undefined` array entries, `NaN`, and `Infinity` to the browser unchanged, like method calls do. Before, a date arrived as a string, and the others arrived as `null`.
- 7682da9: Fiori elements statements that check or do nothing now fail. Before, they passed silently:
  
  - A statement that doesn't end with a method call, for example `await Then.onTheMainPage.onTable().iCheckRows` or a statement that ends with `.and`.
  - A statement that queues no OPA action or check, for example `await Then.onTheMainPage.onTable()` alone.
- 9a82796: A timeout of `0` now means no limit, like in Playwright. The test timeout still applies. This works for `waitForUI5Timeout`, `feTimeout`, the `timeout` option of control calls, `fe.init()`, the UI5 matchers, and `login()`. Before, most calls failed at once with a UI5 error (`the 'timeout' parameter needs to be a positive numeric`), and Fiori elements statements stopped after 1 second.

## 1.0.0

### Major Changes

- 7b92a5a: First release. UI5-aware end-to-end testing for Playwright:
  
  - The `ui5` fixture finds UI5 controls with wdi5/OPA selectors, calls their methods (also as a chain with a single `await`), presses and enters text with OPA's actions, and waits until UI5 is idle before each call. It detects the app frame in a launchpad or SAP Build Work Zone.
  - `expect` adds retrying UI5 matchers, such as `toHaveUI5Text()` and `toHaveUI5Count()`.
  - The `fe` fixture runs SAP's Fiori elements V4 test library (`sap.fe.test`) with typed `Given` / `When` / `Then` statements.
  - `login()` and `ias()` log in to SAP Build Work Zone with SAP IAS once and save the session for Playwright's `storageState`.
  
  Documentation: https://ahangl.github.io/playwright-ui5/
