import { test, expect } from "@playwright/test";
import { deadlineFor, sleep, within } from "../../src/util/time";

test.describe("deadlineFor()", () => {
  test("returns Infinity for 0 (no limit)", () => {
    expect(deadlineFor(0)).toBe(Infinity);
  });

  test("returns now plus the timeout", () => {
    const before = Date.now();
    const deadline = deadlineFor(1_000);
    expect(deadline).toBeGreaterThanOrEqual(before + 1_000);
    expect(deadline).toBeLessThanOrEqual(Date.now() + 1_000);
  });
});

test.describe("within()", () => {
  test("resolves with the promise's value if it settles in time", async () => {
    expect(await within(Promise.resolve(1), 1_000, "fallback")).toBe(1);
  });

  test("resolves with the fallback after the time is up", async () => {
    expect(await within(new Promise(() => {}), 10, "fallback")).toBe("fallback");
  });

  test("returns the promise itself for Infinity", () => {
    const promise = Promise.resolve(1);
    expect(within(promise, Infinity, "fallback")).toBe(promise);
  });
});

test.describe("sleep()", () => {
  test("resolves after the given time", async () => {
    const start = Date.now();
    await sleep(20);
    expect(Date.now() - start).toBeGreaterThanOrEqual(15);
  });
});
