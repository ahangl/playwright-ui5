---
"@ahangl/playwright-ui5": minor
---

`ias({ skipPasswordlessSetup: true })` now sets the opt-out cookie of the SAP IAS passwordless setup page. Before, Playwright rejected the cookie and the error was ignored, so the option never worked. The option is now off by default, like wdi5's `disableBiometricAuthentication`. Logins without the option behave as before, because the cookie was never set. If the cookie can't be set, a warning is logged.

`press({ native: true })` now passes the control's timeout to the click. A click on a covered element fails after `waitForUI5Timeout` (or the control's own `timeout`) instead of at the test timeout.

The `timeout` of `ui5.goTo()` now also covers finding the app frame and loading UI5 and the bridge in it, when it's `0` or larger than `waitForUI5Timeout`. Apps that start slowly no longer need a larger `waitForUI5Timeout` for every call.

Awaited results of typed controls now keep `null`, `undefined`, and primitive members of the UI5 return type. For example, `await row.getBindingContext()` is `RemoteObject<Context> | null | undefined` instead of `RemoteObject<Context>`, and `await button.getTooltip()` is `string | RemoteControl<TooltipBase> | null`. Code that uses such a result directly may need `?.` or `!`. Chains like `row.getBindingContext().getPath()` are unchanged.

`enterText(text, { clearTextFirst: false })` has no effect, because UI5's `RecordReplay.interactWithControl()` doesn't pass the option on. The docs now list it under known limitations.
