---
description: "How playwright-ui5 tests itself: the Playwright projects, the fixture app with a mock OData service, how to test error messages and hard conditions, type tests, and the Work Zone tests."
search: false
sources:
  - playwright.config.ts
  - playwright.unit.config.ts
  - test/
---

# Testing

The package is tested the way users use it: real Playwright tests against a real UI5 app in a real browser. Unit tests cover the helpers that don't need a browser. To run the tests, see [`CONTRIBUTING.md`](https://github.com/ahangl/playwright-ui5/blob/main/CONTRIBUTING.md#commands).

## Projects

| Project                      | Folder          | Content                                                                    |
| ---------------------------- | --------------- | -------------------------------------------------------------------------- |
| `unit`                       | `test/unit`     | Pure functions from `src/`. No browser, no build.                          |
| `local`                      | `test/e2e`      | Self-tests against the fixture app, which `webServer` starts on port 8080. |
| `workzone-setup`, `workzone` | `test/workzone` | Optional tests against a real Work Zone site. See [Work Zone](#work-zone). |

`fullyParallel` is on. That also checks that the package keeps no global state between pages.

## Fixture app

`test/fixture-app/` is a Fiori elements V4 bookshop app (`Books` and `Authors`) served by `ui5 serve` with `@sap-ux/ui5-middleware-fe-mockserver`. The mock server reads `webapp/localService/metadata.xml` and the JSON data, supports drafts, and keeps changes in memory. No SAP system is needed.

- **UI5 comes from SAP's CDN, at a pinned version**, so the tests need internet access, and results don't change when SAP releases a new version.
- **Host pages simulate where apps run:**
  - `webapp/index.html`: a standalone app in the main frame.
  - `webapp/test/iframe.html`: the app in an iframe, without a launchpad.
  - `webapp/test/flpSandbox.html`: the FLP sandbox, with apps embedded in the main frame.
  - `webapp/test/launchpadHost.html`: a Work Zone stand-in, with `sap.ushell.Container` in the main frame and the app opened in an iframe after a delay.
- **Shared data.** Tests run in parallel against one in-memory service. Tests that change data use their own records or clean up first, for example with `discardAuthorDraft()` from `test/e2e/fixture-data.ts`.
- `index.html` gives `html`, `body`, and the component container a height of 100%. Without it, the app is invisible, and native clicks can't reach it.

## Write tests

- Put shared selectors, page objects, and helpers in `test/e2e/helpers.ts`.
- **Test error messages, not only success.** `errorOf()` turns a rejected promise into a value. `expectErrorInSpecFile()` checks that the error points at the spec file, which is what makes Playwright show the right source line.
- **Mark known bugs with `test.fail()`.** Describe the correct behavior and add `test.fail(true, "<reason>")`. When someone fixes the bug, Playwright reports an unexpected pass, and you remove the line.
- **Simulate hard conditions with `page.route()`:**
  - Slow UI5 in iframes: `slowUI5InIframes()` in `launchpad.spec.ts` makes the iframe load `sap-ui-core.js?in-iframe` and delays only that URL. The top frame has already cached the plain URL, so a route on it would never fire. The helper returns whether the delay happened, and the test asserts it.
  - Requests that never finish: `autowait.spec.ts` routes `**/longpoll*` to a handler that never answers.
  - Slow responses and late changes: `timeout.spec.ts` delays OData requests and renames a button after a timer.
  - A whole login landscape: `auth.spec.ts`, see [Authentication](./authentication.md#tests).

## Type tests

`test/types/` contains files that are compiled but never run:

- `control-api.ts` checks the control API types. `expectType<Expected>()(value)` compiles only for exactly that type, and `@ts-expect-error` lines check what must not compile.
- `fe-on-table.ts` checks the `onTable()` overloads.
- `without-sapui5/` is a consumer without `@sapui5/types` and with `skipLibCheck: false`. It proves that the published declaration files compile and that untyped chains accept any method.
- `with-sapui5/` compiles both files with SAP's types.

The consumers use `moduleResolution: "Bundler"` with ESM, so they check only `index.d.mts`, not the CommonJS declaration file.

## Work Zone

`test/workzone/` runs against a real site. `auth.setup.ts` logs in with `login()` and saves `.auth/workzone.json`, which is git-ignored because it holds a live session. `smoke.spec.ts` then opens the launchpad and an app by intent with that session, and runs Fiori elements checks in the app iframe. Without `WORKZONE_URL`, the setup skips itself.

## Debug

- `npx playwright test --project=local --ui` opens UI mode, with time travel through each step.
- `npx playwright show-report` opens the HTML report, with traces of failed tests.
- `npm run start:app` serves the fixture app for your own browser.
- To call the bridge by hand, see [Debug the bridge](./bridge.md#debug-the-bridge).
