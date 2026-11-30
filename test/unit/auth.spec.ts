import { test, expect } from "@playwright/test";
import { credentialsFromEnv } from "../../src/auth";

/** Sets environment variables for one test (`undefined` removes one) and restores them afterwards. */
function useEnv(variables: Record<string, string | undefined>) {
  const saved: Record<string, string | undefined> = {};
  test.beforeEach(() => {
    for (const [name, value] of Object.entries(variables)) {
      saved[name] = process.env[name];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  test.afterEach(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}

test.describe("credentialsFromEnv()", () => {
  test.describe("with the default prefix", () => {
    useEnv({ UI5_USERNAME: "poe@example.com", UI5_PASSWORD: "nevermore" });

    test("reads UI5_USERNAME and UI5_PASSWORD", () => {
      expect(credentialsFromEnv()).toEqual({ username: "poe@example.com", password: "nevermore" });
    });
  });

  test.describe("with a custom prefix", () => {
    useEnv({ BOOKSHOP_USERNAME: "shelley@example.com", BOOKSHOP_PASSWORD: "frankenstein" });

    test("reads <prefix>_USERNAME and <prefix>_PASSWORD", () => {
      expect(credentialsFromEnv("BOOKSHOP")).toEqual({ username: "shelley@example.com", password: "frankenstein" });
    });
  });

  test.describe("without a password", () => {
    useEnv({ BOOKSHOP_USERNAME: "shelley@example.com", BOOKSHOP_PASSWORD: undefined });

    test("names both variables in the error", () => {
      expect(() => credentialsFromEnv("BOOKSHOP")).toThrow(
        "playwright-ui5: set BOOKSHOP_USERNAME and BOOKSHOP_PASSWORD (environment or .env file)"
      );
    });
  });

  test.describe("with an empty username", () => {
    useEnv({ BOOKSHOP_USERNAME: "", BOOKSHOP_PASSWORD: "frankenstein" });

    test("treats it as missing", () => {
      expect(() => credentialsFromEnv("BOOKSHOP")).toThrow(/set BOOKSHOP_USERNAME and BOOKSHOP_PASSWORD/);
    });
  });
});
