# Contributing to playwright-ui5

This page is mostly for maintainers. To ask a question, report a problem, or suggest a feature, start a [discussion](https://github.com/ahangl/playwright-ui5/discussions).

It explains how to set up the repository, run the checks, update the docs, and release. To learn how the code works, read the [maintainer docs](https://ahangl.github.io/playwright-ui5/internal/).

## Set up

You need Node.js 22 or later, and internet access, because the fixture app loads UI5 from SAP's CDN.

```bash
npm install
npx playwright install chromium
```

## Commands

| Command                 | What it does                                                                                                                |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `npm test`              | Builds the package, then runs the unit tests and the self-tests against the fixture app. Starts the app if needed.          |
| `npm run test:unit`     | Runs only the unit tests. Needs no build, no browser, and no fixture app.                                                   |
| `npm run test:workzone` | Builds, then runs the tests against a real SAP Build Work Zone site. See [Test against Work Zone](#test-against-work-zone). |
| `npm run start:app`     | Serves the fixture app on `http://localhost:8080`.                                                                          |
| `npm run typecheck`     | Builds, then type-checks the sources, the browser bridge, and the published types with and without `@sapui5/types`.         |
| `npm run lint`          | Runs ESLint. `lint:fix` fixes what it can.                                                                                  |
| `npm run format`        | Checks formatting with Prettier. `format:fix` rewrites the files.                                                           |
| `npm run docs:dev`      | Serves the docs on `http://localhost:5173/playwright-ui5/`.                                                                 |
| `npm run docs:build`    | Builds the docs. Fails on dead links.                                                                                       |

The fixture app in `test/fixture-app` is a Fiori elements V4 bookshop app with a mock OData service. Its pages in `webapp/test/` simulate an app in an iframe, the FLP sandbox, and Work Zone. To learn more, see [Testing](https://ahangl.github.io/playwright-ui5/internal/testing) in the maintainer docs.

## Test against Work Zone

The Work Zone tests are optional and need a real site and a test user without MFA.

1. Copy `.env.example` to `.env`. Git ignores `.env`.
2. Set `WORKZONE_URL`, `UI5_USERNAME`, and `UI5_PASSWORD`. The other variables are optional.
3. Run `npm run test:workzone`.

## Handle discussions

- If a discussion turns out to be a bug or a planned feature, use **Create issue from discussion**, and link the issue in the discussion.
- If someone outside the maintainers opens an issue or pull request, close it with a link to [Discussions](https://github.com/ahangl/playwright-ui5/discussions).

## Before you open a pull request

1. For a code change, run `npm run lint`, `npm run format`, `npm run typecheck`, and `npm test`.
2. For a docs change, run `npm run docs:build` and `npm run format`.
3. If the change fixes a bug, adds a feature, or changes behavior of the published package, run `npx changeset` and commit the changeset file with the change. You don't release with the pull request. Releases happen separately, see [Release a version](#release-a-version-maintainers). Changes to docs, tests, or tooling don't need a changeset.
4. If the change touches the public API (everything that `src/index.ts` exports, matcher names, step titles, and error messages), keep the old names working. To learn how, see [Change checklists](https://ahangl.github.io/playwright-ui5/internal/checklists#change-the-public-api).

## Write docs

The docs in `docs/` are a [VitePress](https://vitepress.dev) site. A push to `main` that changes them deploys them to GitHub Pages through `.github/workflows/docs.yml`.

- Follow [`docs/STYLE.md`](docs/STYLE.md) and the [Google developer documentation style guide](https://developers.google.com/style).
- Start new user pages from [`docs/_templates/`](docs/_templates/).
- The maintainer docs are in `docs/internal/`. Each page lists the source files it covers in `sources` in its frontmatter. When you change one of those files, update the page.

## Release a version (maintainers)

Maintainers release from time to time, not with every pull request. A release collects the changesets of all pull requests merged since the last release into one version.

[Changesets](https://github.com/changesets/changesets) manages versions and the changelog. To publish to npm, you need to be logged in (`npm login`).

1. Run `npm run version-packages`. It turns the changeset files into a version bump and entries in `CHANGELOG.md`.
2. Commit the version bump and `CHANGELOG.md`.
3. Run `npm run release`. It runs lint, format, and typecheck, publishes to npm, and creates a git tag. If you use an authenticator app, add `-- --otp=<code>`.
4. Run `git push --follow-tags`.
