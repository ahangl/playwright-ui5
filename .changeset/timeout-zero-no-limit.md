---
"@ahangl/playwright-ui5": patch
---

A timeout of `0` now means no limit, like in Playwright. The test timeout still applies. This works for `waitForUI5Timeout`, `feTimeout`, the `timeout` option of control calls, `fe.init()`, the UI5 matchers, and `login()`. Before, most calls failed at once with a UI5 error (`the 'timeout' parameter needs to be a positive numeric`), and Fiori elements statements stopped after 1 second.
