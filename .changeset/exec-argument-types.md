---
"@ahangl/playwright-ui5": patch
---

`ui5.exec()` and `control.exec()` now pass dates, `undefined` array entries, `NaN`, and `Infinity` to the browser unchanged, like method calls do. Before, a date arrived as a string, and the others arrived as `null`.
