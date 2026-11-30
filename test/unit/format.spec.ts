import { test, expect } from "@playwright/test";
import { controlLabel, enterTextTitle, formatArgs, shownText } from "../../src/util/format";
import { shortTitle } from "../../src/util/step";

test.describe("formatArgs()", () => {
  test("formats values as JSON, regular expressions as literals, and functions as fn", () => {
    expect(formatArgs(["Poe", /x/i, () => 1, 3, { a: 1 }, undefined])).toBe('"Poe", /x/i, fn, 3, {"a":1}, undefined');
  });

  test("shortens long values to 80 characters", () => {
    const formatted = formatArgs(["a".repeat(100)]);
    expect(formatted).toHaveLength(80);
    expect(formatted.endsWith("...")).toBe(true);
  });

  test("falls back to the string form of values that aren't JSON", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(formatArgs([cyclic, 1n])).toBe("[object Object], 1");
  });
});

test.describe("shortTitle()", () => {
  test("keeps titles of up to 150 characters", () => {
    const title = "a".repeat(150);
    expect(shortTitle(title)).toBe(title);
  });

  test("shortens longer titles to 150 characters", () => {
    expect(shortTitle("a".repeat(151))).toBe("a".repeat(149) + "…");
  });

  test("doesn't cut emojis in half", () => {
    const title = shortTitle("😀".repeat(200));
    expect(Array.from(title)).toHaveLength(150);
    expect(title).toBe("😀".repeat(149) + "…");
  });
});

test.describe("shownText() and enterTextTitle()", () => {
  test("show the text", () => {
    expect(shownText("Poe", undefined)).toBe("Poe");
    expect(shownText("Poe", { mask: false })).toBe("Poe");
    expect(enterTextTitle("Poe", "sap.m.Input#name")).toBe('ui5: enter "Poe" into sap.m.Input#name');
  });

  test("hide the text with mask", () => {
    expect(shownText("secret", { mask: true })).toBe("***");
    expect(enterTextTitle("secret", "sap.m.Input#pw", { mask: true })).toBe('ui5: enter "***" into sap.m.Input#pw');
  });
});

test.describe("controlLabel()", () => {
  test("joins the class name and the id", () => {
    expect(controlLabel({ className: "sap.m.Button", id: "__button0" })).toBe("sap.m.Button#__button0");
  });
});
