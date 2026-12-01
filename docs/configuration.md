---
description: "The ui5Options (timeouts, app frame, ignored requests) and useful Playwright settings for UI5 apps."
---

# Configuration

Set the options of playwright-ui5 in `ui5Options`, and adjust Playwright's own settings for UI5 apps.

## `ui5Options`

Set options per project or per file through Playwright's `use`:

```ts
// playwright.config.ts
import { defineConfig } from "@playwright/test";
import type { UI5TestOptions } from "@ahangl/playwright-ui5";

export default defineConfig<UI5TestOptions>({
  use: {
    baseURL: "http://localhost:8080",
    ui5Options: {
      waitForUI5Timeout: 15_000,
      feTimeout: 30_000,
      feWaitAfter: true,
      appFrame: "auto",
      ignoreAutoWaitUrls: [/\/longpoll/, "notifications\\?"]
    }
  }
});
```

```ts
// for one file
test.use({ ui5Options: { appFrame: "#application-frame" } });
```

| Option                    | Default                               | Description                                                                                   |
| ------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------- |
| `waitForUI5Timeout`       | `15000`                               | Maximum time in ms to wait until UI5 is idle and for controls to appear.                      |
| `feTimeout`               | `30000`                               | Maximum time in ms for one Fiori elements statement (only `fe`).                              |
| `feWaitAfter`             | `true`                                | `Given` / `When` statements wait until UI5 is idle after their last action.                   |
| `appFrame`                | `"auto"`                              | Which frame runs the app: `"auto"`, `"main"`, or a CSS selector of the app `iframe`.          |
| `launchpadIframeSelector` | [see below](#launchpadiframeselector) | CSS selector that `appFrame: "auto"` uses to find the app iframe of a launchpad or Work Zone. |
| `ignoreAutoWaitUrls`      | `[]`                                  | Requests (XHR and `fetch`) that waiting for UI5 ignores.                                      |

### waitForUI5Timeout

Every control lookup, method call, and action first waits until UI5 is idle: no pending requests, timeouts, promises, or rendering. `goTo` waits after navigating. This option limits that wait and the wait for a control to appear. Most calls also take `{ timeout }` to override it once:

```ts
await ui5.control(selector, { timeout: 30_000 }).press();
```

A `timeout` given to `ui5.control()` also applies to later calls on the returned control.

A [`ui5.goTo()`](./api/ui5#ui5-goto) timeout that's `0` or larger than `waitForUI5Timeout` also gives the app more time to load.

As in Playwright, `0` means no limit: the call waits until UI5 is idle or the control appears, or until the test timeout ends the test.

### feTimeout

The timeout of each Fiori elements statement (`await When.onTheMainPage...`). `fe.init(pages, { timeout })` overrides it for one journey. `0` means no limit.

### feWaitAfter

OPA waits until UI5 is idle before each action, but not after the last one. So a statement such as `When.onTheDetailPage.onFooter().iExecuteSave()` would return while the save request is still running. With `feWaitAfter: true` (default), a `Given` or `When` statement then waits until UI5 is idle, like `ui5.waitForUI5()`, so the next step sees the saved object. The wait is limited by `waitForUI5Timeout`. `Then` statements only check and don't wait afterwards.

`fe.init(pages, { waitAfter: false })` turns it off for one journey. You rarely need that, for example to check a state that only exists while a request is running.

### appFrame

- `"auto"` (default) uses the first of these that applies:
  1. A visible launchpad app iframe (Work Zone or FLP sandbox). playwright-ui5 uses it even while UI5 is still loading inside it, and then waits for UI5 there.
  2. Any other visible iframe that already runs UI5.
  3. The main frame, for a standalone app.

  If the main frame runs a launchpad or Work Zone, playwright-ui5 asks it where the current app runs (`sap.ushell` AppLifeCycle). The home page or an app embedded in the shell window uses the main frame. Otherwise it keeps waiting for the app iframe.

- `"main"`: always the top-level frame.
- Any other string: a CSS selector of the `<iframe>` that hosts the app, for example, `"#application-frame"`.

The detected frame is re-checked before each call, so opening an app from the home page (for example, with the `Shell` page object or `ui5.goTo("#Intent-action")`) switches to the new app's iframe.

### launchpadIframeSelector

Only needed for custom hosts. The default is:

```css
iframe[data-sap-ushell-active="true"], iframe.sapUShellApplicationContainer, iframe[id^="application-"]
```

It's exported as `DEFAULT_LAUNCHPAD_IFRAME_SELECTOR`. To add your own iframe, extend it:

```ts
import { test, DEFAULT_LAUNCHPAD_IFRAME_SELECTOR } from "@ahangl/playwright-ui5";

test.use({ ui5Options: { launchpadIframeSelector: `${DEFAULT_LAUNCHPAD_IFRAME_SELECTOR}, iframe#my-host-app` } });
```

### ignoreAutoWaitUrls

Requests that waiting for UI5 ignores, like wdi5's option of the same name. Use it for requests that never finish, such as long polling or push channels. Without it, every call waits for them until `waitForUI5Timeout` runs out.

- Patterns are RegExps or strings. A string is a regex source, so escape `?` and `.` where needed.
- XHR and `fetch` requests are both covered.
- Requests opened before playwright-ui5 first talks to a frame are still waited for until they finish. In practice that's only a request opened during page load that never finishes.
- Ignoring `fetch` needs the `ui5` fixture: it saves the browser's own `fetch` before UI5 loads. If you create `new UI5(page, options)` yourself, only XHR requests are ignored.

## Playwright options

Everything else is plain Playwright configuration, see [Playwright's test configuration](https://playwright.dev/docs/test-configuration). Useful settings for UI5 apps:

```ts
export default defineConfig<UI5TestOptions>({
  timeout: 120_000, // UI5 apps and launchpads load slowly
  expect: { timeout: 15_000 }, // used by the retrying UI5 matchers
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  }
});
```
