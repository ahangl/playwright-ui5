import { test, expect } from "@playwright/test";
import { encodeForBrowser, REF } from "../../src/control/encode";
import { describeSelector } from "../../src/control/selector";

test.describe("encodeForBrowser()", () => {
  test("keeps JSON values", () => {
    expect(encodeForBrowser("s")).toBe("s");
    expect(encodeForBrowser(1)).toBe(1);
    expect(encodeForBrowser(null)).toBeNull();
    expect(encodeForBrowser({ a: [1, "b", true] })).toEqual({ a: [1, "b", true] });
  });

  test("marks regular expressions", () => {
    expect(encodeForBrowser(/a.b/gi)).toEqual({ __pwui5RegExp: { source: "a.b", flags: "gi" } });
  });

  test("marks dates, and invalid dates as null", () => {
    expect(encodeForBrowser(new Date(0))).toEqual({ __pwui5Date: "1970-01-01T00:00:00.000Z" });
    expect(encodeForBrowser(new Date(NaN))).toEqual({ __pwui5Date: null });
  });

  test("marks NaN and Infinity", () => {
    expect(encodeForBrowser([NaN, Infinity, -Infinity])).toEqual([
      { __pwui5Number: "NaN" },
      { __pwui5Number: "Infinity" },
      { __pwui5Number: "-Infinity" }
    ]);
  });

  test("marks undefined array entries", () => {
    expect(encodeForBrowser([1, undefined, 2])).toEqual([1, { __pwui5Undefined: 1 }, 2]);
  });

  test("encodes nested values", () => {
    expect(encodeForBrowser({ a: { b: [/x/] } })).toEqual({
      a: { b: [{ __pwui5RegExp: { source: "x", flags: "" } }] }
    });
  });

  test("turns remote controls and objects into references", () => {
    const control = Object.defineProperty({}, REF, { value: { id: "btn" } });
    const object = Object.defineProperty({}, REF, { value: { handle: "h1" } });
    expect(encodeForBrowser([control, object])).toEqual([
      { __pwui5Ref: { id: "btn" } },
      { __pwui5Ref: { handle: "h1" } }
    ]);
  });

  test("leaves class instances alone", () => {
    const map = new Map();
    expect(encodeForBrowser(map)).toBe(map);
  });
});

test.describe("describeSelector()", () => {
  test("writes regular expressions as literals", () => {
    expect(describeSelector({ id: /^go/i, properties: { text: "Go" } })).toBe(
      '{"id":"/^go/i","properties":{"text":"Go"}}'
    );
  });

  test("writes dates, invalid dates, and numbers that JSON can't hold", () => {
    expect(describeSelector({ properties: { date: new Date(0), invalid: new Date(NaN), n: NaN } })).toBe(
      '{"properties":{"date":"1970-01-01T00:00:00.000Z","invalid":"Invalid Date","n":"NaN"}}'
    );
  });

  test("writes remote controls by their string form", () => {
    const control = Object.defineProperty({ toString: () => "UI5Control(sap.m.Table#t)" }, REF, {
      value: { id: "t" }
    });
    expect(describeSelector({ ancestor: control })).toBe('{"ancestor":"UI5Control(sap.m.Table#t)"}');
  });
});
