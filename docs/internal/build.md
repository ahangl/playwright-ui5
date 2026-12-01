---
description: "How the playwright-ui5 sources become the published package: the bridge embedded as a string, CommonJS and ESM output, optional SAPUI5 types, the TypeScript checks, and the docs site."
search: false
sources:
  - tsup.config.ts
  - scripts/mark-optional-types.mjs
  - package.json
  - tsconfig.json
  - tsconfig.browser.json
  - src/virtual.d.ts
---

# Build

`npm run build` runs tsup, then `scripts/mark-optional-types.mjs`. The result in `dist/` is the only thing npm publishes.

## Package shape

- **CommonJS and ESM.** Playwright projects use both, so tsup builds `index.js` and `index.mjs`, each with its own declaration file (`index.d.ts` and `index.d.mts`). In `exports`, `types` comes first in each condition, because TypeScript reads the conditions in order.
- **No runtime dependencies.** `@playwright/test` is a peer dependency and external to the bundle, so `test.extend()` and `expect.extend()` work on the user's copy. `@sapui5/types` is an optional peer dependency, only for types.
- **Source maps** are published, so stack traces can point at `src/`. `src/util/stack.ts` treats both `dist/` and `src/` frames as library frames.

## The bridge as a string

The bridge must run in the browser, so `ensureBridge()` evaluates its source text. Reading a separate file at runtime would depend on paths that differ between CommonJS, ESM, and bundlers. So the build embeds the code as a string.

`src/bridge/inject.ts` imports `virtual:pwui5-bridge`. The esbuild plugin in `tsup.config.ts` resolves that name and runs a second esbuild build of `src/browser/bridge.ts`: bundled, as an IIFE, for ES2019, and minified. The module it returns exports that code as a string. `src/virtual.d.ts` declares the module for TypeScript.

The bridge ends its imports with `export {};`, so esbuild treats it as an ES module and doesn't wrap the IIFE in a CommonJS helper. Don't remove it.

## Optional SAPUI5 types

`src/fe/types.ts` imports types from `sap/fe/test/*`. Without `@sapui5/types`, a user with `skipLibCheck: false` would get error TS2307 from the declaration files. The fix is `// @ts-ignore` above those imports, which makes them `any`. tsup's declaration bundler drops comments on imports, so `mark-optional-types.mjs` adds them back after the build. It fails if it finds no `sap/*` import, so a refactor can't silently skip it. Playwright uses the same approach for its optional `zod` dependency.

## TypeScript checks

The code runs in two environments, so there are two configurations, both with `noEmit`. tsup compiles, and TypeScript only checks:

- `tsconfig.json`: Node.js code, tests, and configs, with Node.js and SAPUI5 types.
- `tsconfig.browser.json`: `src/browser` only, without Node.js types, for ES2019.

`npm run typecheck` builds first, then checks both, plus the two consumer projects in `test/types/` (with and without `@sapui5/types`). Those check the published declaration files. See [Testing](./testing.md#type-tests).

## Tests import the package by name

End-to-end tests import `@ahangl/playwright-ui5`, which Node.js resolves through `exports` to `dist/`. That's why `npm test` builds first: the tests run exactly what users install. Unit tests in `test/unit/` import single modules from `src/` instead.

## Lint and format

ESLint uses the JavaScript and `typescript-eslint` recommended rules, with `eslint-config-prettier` last. Files that need `any` for untyped UI5 objects disable `no-explicit-any` at the top. Prettier formats everything, including the docs.

## Docs site

The docs in `docs/` are a VitePress site:

- `docs/.vitepress/config.mts` defines the navigation. The maintainer pages have their own sidebar under `/internal/`.
- `vitepress-plugin-llms` generates `llms.txt` and `llms-full.txt` from the user pages. `ignoreFiles` keeps the maintainer pages out, and `search: false` in their frontmatter keeps them out of the site search.
- `srcExclude` keeps `STYLE.md` and `_templates/` off the site.
- `.github/workflows/docs.yml` deploys to GitHub Pages on every push to `main` that changes `docs/` or the package files.
