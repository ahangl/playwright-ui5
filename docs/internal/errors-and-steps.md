---
description: "How src/util/ makes every playwright-ui5 call a readable Playwright test step and makes errors point at the user's test line instead of library code."
search: false
sources:
  - src/util/step.ts
  - src/util/stack.ts
  - src/util/format.ts
  - src/util/time.ts
---

# Errors and steps

Two promises to users depend on `src/util/`: every call shows up as a readable step in the report, and every failure highlights the user's test line, not a line in `node_modules`.

## The problem

Playwright picks the source snippet of a failure from the error's stack. A plain error from this package points into `dist/index.js`. Worse, chains run after `await`, when the test line is no longer on the call stack at all.

## Capture the call site

Every entry point creates `new Error()` synchronously, when the user calls it, and keeps it as `site`. The error is never thrown. It only records where the call came from. When the operation fails later, the real error is built from it:

- `errorAt(message, site)` creates an error whose stack has one frame: the first frame of `site` outside the package (`callerLocation()`).
- `errorAtSite(error, site)` does the same for a caught value.
- `cleanStack(error)` removes library frames from errors that are thrown directly.

`isLibraryStackFrame()` treats Node.js internals, `node_modules`, and this package's `dist/` and `src/` as library code. Tests in `test/` count as user code.

**When you add an entry point, capture `new Error()` in the synchronous part of the call, and throw through `errorAt()`.** Otherwise the report points at library code.

## Steps

`step(title, body, site?)` wraps `test.step()`:

- Outside a running test, for example in a global setup, it runs `body()` without a step.
- It sets the step's location to the user's line, so the report links each step to the test.
- It shortens titles to 150 characters without splitting an emoji.

It doesn't use Playwright's `box: true`. A boxed step replaces error stacks with the stack of the `test.step()` call, which is inside this library.

### Nested steps

`ui5.goTo()` calls `waitForUI5()`, actions resolve a chain first, and matchers retry chains. Each inner call would add a step. `withoutSteps(fn)` sets a flag in `AsyncLocalStorage`, and `step()` skips steps while it's set. The flag follows the async call tree, so parallel tests don't affect each other.

## Titles and masking

`src/util/format.ts` builds titles and labels: `formatArgs()` prints arguments (cut to 80 characters), `controlLabel()` prints `className#id`, and `enterTextTitle()` shows `***` for `enterText(..., { mask: true })`. Masking covers step titles and error messages only. Playwright traces still record the typed value.

## Deadlines

`src/util/time.ts` has `sleep()`, `deadlineFor()`, and `within()`. `deadlineFor(0)` returns `Infinity`, so `0` means no limit wherever the code uses it.

## Tests

`test/unit/stack.spec.ts` and `test/unit/format.spec.ts` cover these helpers. End-to-end tests call `expectErrorInSpecFile()` from `test/e2e/helpers.ts` to check that an error's first stack frame is in the spec file.
