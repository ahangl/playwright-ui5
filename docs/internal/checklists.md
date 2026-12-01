---
description: "Checklists for common changes to playwright-ui5: a bridge function, a matcher, an option, a member of UI5Control, and changes to the public API."
search: false
sources:
  - src/index.ts
  - src/browser/protocol.ts
  - src/expect.ts
  - src/config.ts
  - src/control/remote.ts
---

# Change checklists

Each checklist names the files that one kind of change touches. Before you finish, run the checks in [`CONTRIBUTING.md`](https://github.com/ahangl/playwright-ui5/blob/main/CONTRIBUTING.md#before-you-open-a-pull-request).

## Add a bridge function

1. Add the function in the right section of `src/browser/bridge.ts`, and add it to the object assigned to `window.__pwui5`. Start it with `await ready`, and call `waitForUI5()` if it reads or changes the app.
2. Return a result object for expected failures instead of throwing, if Node.js needs details, as `runChain()` does.
3. Declare new argument and result types in `src/browser/protocol.ts`.
4. Bump `BRIDGE_VERSION`. See [Versioning](./bridge.md#versioning).
5. Call it from Node.js with `callBridge()`, inside a `step()`, with a `site` from the user's call.

## Add a matcher

1. Add the matcher to `ui5Matchers` in `src/expect.ts`. Use `retry()` to read, `valueMatches()` to compare, and `matcherResult()` for the message, so it behaves like the others.
2. Add tests to `test/e2e/expect.spec.ts`, including `.not` and the failure message.
3. Add a type check to `test/types/control-api.ts` if the matcher accepts only some receivers.
4. Document it in `docs/api/expect.md`, and add a changeset.

## Add an option

1. Add the field with JSDoc to `UI5Options` in `src/config.ts`, and its default to `resolveOptions()`. `0` must mean no limit for timeouts.
2. If the bridge needs it, pass it through the bridge settings, as `ignoreAutoWaitUrls` does.
3. Document it in `docs/configuration.md`, and add a changeset.

## Add a member to `UI5Control` or `UI5Object`

Every member hides the UI5 method of the same name. See [Pitfall: members hide UI5 methods](./controls-and-chains.md#pitfall-members-hide-ui5-methods).

1. Search `node_modules/@sapui5/types/types/*.d.ts` for the name. If a UI5 class has a method of that name, pick another name.
2. For internal helpers, write a module-level function, not a private method.
3. If chains should offer the member too, add it to `CONTROL_HELPERS` or `CONTROL_ACTIONS` in `src/control/chain.ts`.

## Change the public API

At least one app uses the package, and its tests break on a breaking change. The public API is more than what `src/index.ts` exports. It also includes matcher names, option names, step titles, and error messages that tests may match on.

1. To rename, add the new name and keep the old one as an alias with `@deprecated Use {@link NewName} instead. May be removed in the next major version.` Examples: `ui5.resetFrame()` and `toHaveUI5BindingPath()`.
2. Compare `dist/index.d.ts` before and after the change. Only additions and deprecations should show up.
3. Update the API reference in `docs/api/`, and add a changeset that names the old and the new name.
4. Remove deprecated names only in a major version.

The bridge protocol (`window.__pwui5` and `protocol.ts`) isn't public. Change it freely, and bump `BRIDGE_VERSION`.
