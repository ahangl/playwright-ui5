---
"@ahangl/playwright-ui5": patch
---

ESM projects that resolve types like Node (`moduleResolution: "nodenext"`) now get `dist/index.d.mts`, the declaration file for the ESM build, instead of the CommonJS one.
