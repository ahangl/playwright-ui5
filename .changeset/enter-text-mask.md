---
"@ahangl/playwright-ui5": patch
---

`enterText()` and `ui5.enterText()` take a `mask` option. With `{ mask: true }`, step titles and error messages show `"***"` instead of the entered text, for example, for passwords. Playwright traces still contain the text.
