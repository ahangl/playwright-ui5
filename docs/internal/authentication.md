---
description: "How login() and the ias() provider in src/auth/ log in to SAP Build Work Zone through SAP IAS, save the session, and are tested without a real landscape."
search: false
sources:
  - src/auth/index.ts
  - src/auth/ias.ts
  - src/auth/types.ts
---

# Authentication

`src/auth/` logs in once through SAP Identity Authentication (IAS) and saves the session, so later tests skip the login. Login pages aren't UI5 apps, so this module uses plain Playwright locators and no bridge.

## Providers

`login(page, options)` doesn't know how an identity provider works. It validates the URL, fills defaults (`ias()`, `credentialsFromEnv()`, 60 seconds), calls `provider.login(page, { url, credentials, timeout })`, and saves `storageState` if `storageStatePath` is set.

`AuthProvider` is the extension point: teams with another identity provider write an object with `name` and `login()`. Keep provider-specific code out of `login()`.

The URL must be absolute, because the provider compares origins to detect that the login is done.

## The IAS flow

`ias(options)` in `src/auth/ias.ts`:

1. Opens the URL, then races three outcomes: the login form appears, the IdP selection link appears (only with `idpDomain`), or the page is on the app origin. If the session is still valid, it's done.
2. On an XSUAA page with several identity providers, clicks the link for `idpDomain`.
3. With `skipPasswordlessSetup`, sets IAS's opt-out cookie for the passwordless setup page, as wdi5 does. Failures there only log a warning.
4. Fills the username. If the password field isn't visible, it's the identifier-first form: clicks **Continue** and waits for the password.
5. Fills the password, submits, and races two outcomes: back on the app origin, or an error element with text. Wrong credentials fail right away, not after the timeout.

Design rules:

- **One deadline for the whole login**, not one per step. Every wait uses the remaining time, at least 1 second. `0` means no limit.
- **Errors include the IdP's own text**, or the current URL if there's none, and keep the original error as `cause`.
- **MFA isn't supported.** Test users need password-only login.

### Known weakness

If the app origin first serves a page that redirects to the IdP with JavaScript after the page has loaded, the first race can report "on the app origin" too early, and `login()` saves a session that isn't logged in. XSUAA and Work Zone use HTTP redirects, so this hasn't happened yet. A fix would wait briefly in that branch and check again.

## Tests

`test/e2e/auth.spec.ts` fakes the whole landscape with request routing on hosts under the reserved `.test` domain: a Work Zone page that redirects without a session cookie, an XSUAA IdP selection page, both IAS form variants, and a callback that sets the cookie. A catch-all route aborts every other request, so nothing leaves the machine.

The real Work Zone tests in `test/workzone/` run only when `WORKZONE_URL` is set. See [Testing](./testing.md#work-zone).
