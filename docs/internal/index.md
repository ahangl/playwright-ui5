---
description: "Overview of the playwright-ui5 internals for maintainers: the two halves of the package, its layers, the design principles, and a map of the source."
search: false
sources:
  - src/index.ts
---

# Maintainer docs

These pages explain how playwright-ui5 works and why it's built that way. To set up the repository, run the checks, or release, see [`CONTRIBUTING.md`](https://github.com/ahangl/playwright-ui5/blob/main/CONTRIBUTING.md).

## The core idea

A Playwright test runs in Node.js, and the UI5 app runs in the browser. Only JSON crosses between them. So the package has two halves:

```txt
 Node.js (test process)                           Browser (app frame)
 ──────────────────────                           ───────────────────
 await ui5.control(sel).getText()  ──JSON──▶      window.__pwui5  (the bridge)
                                   ◀──JSON──        finds the control with RecordReplay,
                                                    calls getText(), returns "Go"
 src/ui5.ts, src/control/, src/fe/,               src/browser/bridge.ts
 src/expect.ts, src/auth/                         (bundled into a string, injected at runtime)
```

Everything else is detail around this idea: getting the bridge into the right frame, making remote calls feel like local method calls, and producing errors that point at the test line.

## Layers

| Layer            | Files                                                             | Job                                                                  |
| ---------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------- |
| Public API       | `fixtures.ts`, `ui5.ts`, `expect.ts`, `fe/`, `auth/`, `config.ts` | What users call. `src/index.ts` defines the public surface.          |
| Remote objects   | `control/remote.ts`, `control/chain.ts`, `control/encode.ts`      | Node.js stand-ins for browser objects, lazy chains, and encoding.    |
| Transport        | `frame/resolveAppFrame.ts`, `frame/probe.ts`, `bridge/inject.ts`  | Find the app frame, inject the bridge, call it.                      |
| Bridge (browser) | `browser/bridge.ts`, `browser/protocol.ts`                        | Find controls, run chains, wait for UI5, act, and run `sap.fe.test`. |
| Cross-cutting    | `util/step.ts`, `util/stack.ts`, `util/format.ts`, `util/time.ts` | Report steps, error locations, titles, and deadlines.                |

`src/auth/` is the exception: it runs before any UI5 app has loaded, so it uses plain Playwright locators and no bridge.

## Design principles

Most of the code follows from these decisions. Keep them when you change it.

1. **Reuse SAP's test APIs.** The bridge delegates control search, waiting, and pressing to `sap/ui/test/RecordReplay` and OPA, and it runs `sap.fe.test` unchanged. SAP keeps those APIs working across UI5 versions, so the package doesn't have to.
2. **Only JSON crosses the boundary.** UI5 objects stay in the browser. Node.js holds a control id or an object handle, plus the class name and method names.
3. **Every operation waits until UI5 is idle first.** Users never need `waitForTimeout()`.
4. **One round trip per chain.** `getItems(0).getBindingContext().getPath()` runs in one `frame.evaluate()`.
5. **Getters are lazy, actions are eager.** A chain of getters runs when it's awaited. `press()` and `enterText()` start right away, so a missing `await` still performs the action.
6. **Errors point at the test line.** Every entry point captures the caller's stack when the user calls it, and errors are rebuilt from it. See [Errors and steps](./errors-and-steps.md).
7. **Types are optional.** Without `@sapui5/types`, everything works untyped. With it, `ui5.control<Button>()` offers typed methods.
8. **No global state.** Settings and caches belong to a `UI5` instance or a `Page`, so tests can run in parallel.

## Source map

```txt
src/
├── index.ts            public exports
├── fixtures.ts         `test` with the `ui5` and `fe` fixtures
├── config.ts           options and defaults
├── ui5.ts              class UI5 (the `ui5` fixture)
├── expect.ts           `expect` with the UI5 matchers
├── virtual.d.ts        type of the build-time module "virtual:pwui5-bridge"
├── browser/            runs in the browser: bridge.ts, protocol.ts (wire types)
├── bridge/inject.ts    injects and calls the bridge
├── frame/              finds the app frame: resolveAppFrame.ts, probe.ts
├── control/            selector.ts, encode.ts, remote.ts, chain.ts
├── fe/                 FioriElements.ts, messages.ts, types.ts
├── auth/               login(), credentialsFromEnv(), ias()
└── util/               step.ts, stack.ts, format.ts, time.ts
```

## Pages

| Page                                            | Read it before you change                                      |
| ----------------------------------------------- | -------------------------------------------------------------- |
| [Request flow](./request-flow.md)               | Fixtures, options, `UI5`, frame detection, or injection        |
| [Browser bridge](./bridge.md)                   | Anything in `src/browser/`                                     |
| [Controls and chains](./controls-and-chains.md) | `src/control/` or `src/expect.ts`                              |
| [Fiori elements](./fiori-elements.md)           | `src/fe/` or the `fe` part of the bridge                       |
| [Authentication](./authentication.md)           | `src/auth/`                                                    |
| [Errors and steps](./errors-and-steps.md)       | `src/util/`, or any error message                              |
| [Build](./build.md)                             | `tsup.config.ts`, `package.json`, `tsconfig*.json`, `scripts/` |
| [Testing](./testing.md)                         | `test/`                                                        |
| [Change checklists](./checklists.md)            | Before you add a bridge function, matcher, option, or export   |

## Prerequisites

These pages assume that you know the following. If you don't, read the linked docs first.

- Playwright [fixtures](https://playwright.dev/docs/test-fixtures), [frames](https://playwright.dev/docs/frames), [`frame.evaluate()`](https://playwright.dev/docs/evaluating), and [custom matchers](https://playwright.dev/docs/test-assertions#add-custom-matchers-using-expectextend).
- UI5 [control selectors and `RecordReplay`](https://ui5.sap.com/#/api/sap.ui.test.RecordReplay), [OPA](https://ui5.sap.com/#/api/sap.ui.test.Opa5), and [`sap.fe.test`](https://ui5.sap.com/#/api/sap.fe.test).
- JavaScript [`Proxy`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy), thenables, and Node.js [`AsyncLocalStorage`](https://nodejs.org/api/async_context.html#class-asynclocalstorage).

## Glossary

| Term           | Meaning                                                                                                    |
| -------------- | ---------------------------------------------------------------------------------------------------------- |
| Bridge         | The script from `src/browser/bridge.ts`. In the page, it's `window.__pwui5`.                               |
| App frame      | The frame (main frame or iframe) that runs the app under test.                                             |
| Shell frame    | The top-level frame. In a launchpad or Work Zone, it shows the header while the app runs in an iframe.     |
| Remote control | A `UI5Control` in Node.js that stands for a control in the browser.                                        |
| Remote object  | A `UI5Object` that stands for any other browser object, such as a binding context, kept under a handle id. |
| Chain          | Recorded method calls, such as `.getItems(0).getText()`, that run in one round trip when awaited.          |
| Statement      | One Fiori elements line, such as `When.onTheMainPage.onTable().iPressRow(...)`.                            |
| UI5 is idle    | No pending requests, timers, or rendering, as `RecordReplay.waitForUI5()` reports it.                      |
