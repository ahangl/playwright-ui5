import path from "node:path";
import { test, expect } from "@playwright/test";
import {
  callerLocation,
  cleanStack,
  errorAt,
  errorAtSite,
  isLibraryStackFrame,
  parseStackFrame
} from "../../src/util/stack";

function errorWithStack(...frames: string[]): Error {
  const error = new Error("boom");
  error.stack = ["Error: boom", ...frames.map((frame) => `    at ${frame}`)].join("\n");
  return error;
}

const USER_FRAME = "t (/project/test/a.spec.ts:3:4)";
const LIBRARY_FRAMES = ["f (/project/node_modules/lib/a.js:1:1)", "node:internal/process/task_queues:95:5"];

test.describe("parseStackFrame()", () => {
  test("reads a stack frame with a function name", () => {
    expect(parseStackFrame("    at fn (/a/b.ts:1:2)")).toEqual({ file: "/a/b.ts", line: 1, column: 2 });
  });

  test("reads a stack frame without a function name", () => {
    expect(parseStackFrame("at /a/b.ts:3:4")).toEqual({ file: "/a/b.ts", line: 3, column: 4 });
  });

  test("reads async stack frames and strips file://", () => {
    expect(parseStackFrame("at async fn (file:///a/b.ts:5:6)")).toEqual({ file: "/a/b.ts", line: 5, column: 6 });
    expect(parseStackFrame("at async /a/b.ts:5:6")).toEqual({ file: "/a/b.ts", line: 5, column: 6 });
  });

  test("reads Windows paths", () => {
    expect(parseStackFrame("at fn (C:\\x\\y.ts:7:8)")).toEqual({ file: "C:\\x\\y.ts", line: 7, column: 8 });
  });

  test("returns undefined for other lines", () => {
    expect(parseStackFrame("Error: boom")).toBeUndefined();
    expect(parseStackFrame("at <anonymous>")).toBeUndefined();
  });
});

test.describe("isLibraryStackFrame()", () => {
  test("treats node internals and node_modules as library code", () => {
    expect(isLibraryStackFrame("node:internal/x")).toBe(true);
    expect(isLibraryStackFrame("/p/node_modules/x.js")).toBe(true);
    expect(isLibraryStackFrame("C:\\p\\node_modules\\x.js")).toBe(true);
  });

  test("treats this package's sources as library code", () => {
    expect(isLibraryStackFrame(path.resolve(__dirname, "../../src/util/format.ts"))).toBe(true);
  });

  test("treats test files as user code", () => {
    expect(isLibraryStackFrame("/somewhere/test/a.spec.ts")).toBe(false);
    expect(isLibraryStackFrame(__filename)).toBe(false);
  });
});

test.describe("callerLocation()", () => {
  test("returns the first stack frame of user code", () => {
    expect(callerLocation(errorWithStack(...LIBRARY_FRAMES, USER_FRAME))).toEqual({
      file: "/project/test/a.spec.ts",
      line: 3,
      column: 4
    });
  });

  test("returns undefined without user code", () => {
    expect(callerLocation(errorWithStack(...LIBRARY_FRAMES))).toBeUndefined();
  });
});

test.describe("cleanStack()", () => {
  test("removes library stack frames and keeps the message", () => {
    const error = cleanStack(errorWithStack(LIBRARY_FRAMES[0], USER_FRAME, LIBRARY_FRAMES[1]));
    expect(error.stack).toBe(`Error: boom\n    at ${USER_FRAME}`);
  });

  test("returns values that aren't errors unchanged", () => {
    expect(cleanStack("boom")).toBe("boom");
  });
});

test.describe("errorAt()", () => {
  test("creates an error located only at the user's line", () => {
    const error = errorAt("failed", errorWithStack(...LIBRARY_FRAMES, USER_FRAME));
    expect(error.message).toBe("failed");
    expect(error.stack).toBe("Error: failed\n    at /project/test/a.spec.ts:3:4");
  });

  test("leaves out the location if there's no user code", () => {
    expect(errorAt("failed", errorWithStack(...LIBRARY_FRAMES)).stack).toBe("Error: failed");
  });
});

test.describe("errorAtSite()", () => {
  test("keeps the message of an error and the string form of other values", () => {
    const site = errorWithStack(USER_FRAME);
    expect(errorAtSite(new Error("failed"), site).message).toBe("failed");
    expect(errorAtSite("failed", site).message).toBe("failed");
    expect(errorAtSite(42, site).stack).toBe("Error: 42\n    at /project/test/a.spec.ts:3:4");
  });
});
