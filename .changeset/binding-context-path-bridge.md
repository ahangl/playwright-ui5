---
"@ahangl/playwright-ui5": patch
---

`control.getBindingContextPath()` now works like the other control methods:

- It waits until UI5 is idle, so it no longer returns the old path right after an action.
- It works after a page reload instead of failing with `TypeError: Cannot read properties of undefined`.
- Its errors point at the test line.

If the control no longer exists, it now throws `control '...' does not exist (anymore)` instead of returning `undefined`.
