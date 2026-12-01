---
description: "How remote controls, remote objects, lazy chains, actions, ui5.controls() queries, and the retrying UI5 matchers work in src/control/ and src/expect.ts."
search: false
sources:
  - src/control/selector.ts
  - src/control/encode.ts
  - src/control/remote.ts
  - src/control/chain.ts
  - src/expect.ts
---

# Controls and chains

This page explains the Node.js objects that stand for UI5 controls, how a chain of calls runs in one round trip, and how the matchers retry.

## Remote controls and objects

`src/control/remote.ts` turns the bridge's descriptors into objects:

- **`UI5Control`** has `id`, `className`, `domRefId`, and `methods`, plus helpers: `locator()`, `call()`, `getProperty()`, `setProperty()`, `getAggregation()`, `getBindingContextPath()`, `press()`, `enterText()`, `exec()`, and `reload()`.
- **`UI5Object`** stands for any other object and has `handle`, `className`, `methods`, `call()`, and `release()`.
- Both store their `Ref` and their remote context (frame and timeout) under non-enumerable `Symbol.for()` keys, so they don't collide with UI5 method names or clutter error output.
- `locator()` uses `[id="..."]` instead of `#id`, because UI5 ids contain characters like `:` and `.`.

`createRemoteControl()` wraps each instance in a `Proxy` (`withDynamicMethods()`):

1. Members of the class come first.
2. A name in `methods` becomes a function that calls `call(name, ...args)`.
3. Anything else is `undefined`. In particular, `then` is `undefined`, so `await control` returns the control.

### Pitfall: members hide UI5 methods

Because members come first, **every member of `UI5Control` or `UI5Object`, including private methods, hides the UI5 method of the same name**, at runtime and in the types (`Promisified<T, UI5Control>` drops it). For example, `getBindingContextPath()` hides the method of the same name on `sap.rules.ui.RuleBuilder`.

Before you add a member, search `node_modules/@sapui5/types/types/*.d.ts` for that name. For internal helpers, use module-level functions, as `interact()` in `remote.ts` does.

## Chains

`createChain(source, steps, site)` in `src/control/chain.ts` returns a `Proxy`. The source says where the chain starts: a selector, a `Ref`, or the result of an action. Its `get` trap decides what a property means:

| Property                                             | Result                                                                        |
| ---------------------------------------------------- | ----------------------------------------------------------------------------- |
| `then`, `catch`, `finally`                           | Runs the chain once and caches the promise.                                   |
| `CHAIN` symbol                                       | The internals that the matchers use: the description and an uncached `run()`. |
| `exec`, `locator`, `getBindingContextPath`, `reload` | Resolves the chain to a control, then calls the helper, as one step.          |
| `press`, `enterText`                                 | Starts the action right away, and returns a chain on the same control.        |
| Any other string                                     | Returns a new chain with one more step.                                       |

Each call returns a new chain, so a chain can branch: `table.getItems(0)` and `table.getItems(1)` share nothing.

Summary of what runs when:

```txt
ui5.control(sel)                    lazy: nothing until awaited
ui5.control(sel).getText()          lazy: one round trip when awaited
remoteControl.getText()             lazy: chain that starts at { ref }
remoteControl.press()               eager: starts now, returns a chain
ui5.control(sel).press().getText()  press now, getText when awaited
ui5.controls(sel)                   lazy: one round trip when awaited
expect(chain).toHaveUI5Text(...)    runs the chain again on every attempt
```

### Why actions are eager

`press()` and `enterText()` start before `await`. Otherwise a missing `await` would silently skip the action. After the action, `refreshOrKeep()` reloads the descriptor, because the action may have re-rendered the control. If the action destroyed it, such as the **OK** button of a closed dialog, the old descriptor is kept and the action still succeeds.

`press({ native: true })` waits until UI5 is idle, then clicks the DOM element with Playwright, with the control's timeout. All other actions go through the bridge's `interact()`.

### Error messages

When the bridge reports a failure, `runChain()` prints each hop, so the user sees which step failed and what the steps before it returned:

```txt
playwright-ui5: ui5.control({"controlType":"sap.m.Table"}).getItems(0).getBindingContext().getPth() failed at .getPth():
  'getPth' is not a function on sap.ui.model.odata.v4.Context
  ✔ ui5.control({"controlType":"sap.m.Table"}) → sap.m.Table#__table0
  ✔ getItems(0) → sap.m.ColumnListItem#__item1
  ✔ getBindingContext() → sap.ui.model.odata.v4.Context
  ✘ getPth()
```

Every chain step captures `new Error()` when it's created, and the error is thrown with `errorAt()` at that location. See [Errors and steps](./errors-and-steps.md).

## `ui5.controls()` queries

`createControlsQuery()` returns a plain thenable, not a proxy. It runs the bridge's `findControls()` once and returns the current matches. It doesn't wait for a number of matches. Its internals have `kind: "controls"`, so only `toHaveUI5Count()` accepts it.

## Types

The second half of `remote.ts` is types only. It lets `ui5.control<Button>(sel).getText()` return `Promise<string>`.

- `Remote<R>` maps a UI5 return type to its Node.js form: primitives and dates stay, controls become `RemoteControl`, other objects become `RemoteObject`, arrays map their entries.
- `ChainMethod` adds the `(index: number)` overload for aggregation getters.
- Without a type parameter (`unknown`), chains use `DynamicMethods` and `UntypedChain`. They accept any method but aren't `any`, so the matchers still type-check their receivers.

`test/types/control-api.ts` checks these types. Run `npm run typecheck` after you change them.

## Matchers

`src/expect.ts` adds the UI5 matchers with `expect.extend()`. They take a chain, not a value, because they need something they can run again.

`retry()` runs the loop:

- Each attempt gets its own timeout between 200 ms and 2 seconds, so a first attempt that waits for a missing control can't use up the whole `expect` timeout.
- Attempts run in `withoutSteps()`, so the report shows one step per matcher.
- An error counts as "no match", and its first line goes into the failure message.
- It stops when `pass !== isNot`, so `.not.toHaveUI5Text("Loading")` waits until the text changes.
- Between attempts, it waits 100, 250, 500, then 1,000 ms, like Playwright's own assertions.

`valueMatches()` compares with `isDeepStrictEqual()`, and a `RegExp` matches strings. `toBeUI5Visible()` checks more than the `visible` property: the DOM element must exist and have a layout box.

`toHaveUI5BindingPath()` is a deprecated alias of `toHaveUI5BindingContextPath()`. Both share `bindingContextPathMatcher()`.
