---
"@ahangl/playwright-ui5": patch
---

Fiori elements statements that check or do nothing now fail. Before, they passed silently:

- A statement that doesn't end with a method call, for example `await Then.onTheMainPage.onTable().iCheckRows` or a statement that ends with `.and`.
- A statement that queues no OPA action or check, for example `await Then.onTheMainPage.onTable()` alone.
