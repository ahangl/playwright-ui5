---
"@ahangl/playwright-ui5": minor
---

`ui5.resetAppFrame()` is the new name of `ui5.resetFrame()`, and the `toHaveUI5BindingContextPath()` matcher is the new name of `toHaveUI5BindingPath()`, which matches `getBindingContextPath()`. The old names still work but are deprecated, and may be removed in the next major version.

The browser bridge that the library injects into the app frame uses a new internal message format (bridge version 2). This doesn't change how you use the library. If your `exec()` callbacks call `window.__pwui5` directly, only `byId()` keeps its name.
