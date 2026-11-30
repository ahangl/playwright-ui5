import { defineConfig } from "@playwright/test";

/**
 * Unit tests only (`npm run test:unit`): no browser and no fixture app server. `npm test` runs the
 * same tests through the `unit` project of playwright.config.ts.
 */
export default defineConfig({
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: "list",
  projects: [{ name: "unit", testDir: "test/unit" }]
});
