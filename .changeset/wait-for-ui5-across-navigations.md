---
"@ahangl/playwright-ui5": patch
---

Waiting for UI5 in a frame now checks the frame's current document every 250 ms instead of using a single in-page wait. This addresses a suspected cause of `ui5.goTo("#<intent>")` from a launchpad home page failing with `UI5 was not found in frame '…'` although the app had loaded: the app iframe was still on its initial `about:blank` document when the wait started. A frame that's detached during the wait fails at once with a clear error.

When the frame navigates while the bridge is being injected, the injection now starts over in the new document instead of failing with `Execution context was destroyed`.

Injecting the bridge into a frame now has its own limit of `waitForUI5Timeout`, counted from when UI5 is found, and fails with `the bridge in frame '…' wasn't ready within …ms`. Before, an app whose UI5 never finished starting, for example because its UI5 files failed to load, made the call wait until the test timeout.
