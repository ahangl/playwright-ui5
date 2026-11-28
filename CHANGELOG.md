# @ahangl/playwright-ui5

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
