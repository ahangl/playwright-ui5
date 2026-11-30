import { test, expect } from "@playwright/test";
import type { FeStep } from "../../src/browser/protocol";
import {
  describeFrameUrl,
  describeSteps,
  emptyStatementMessage,
  failureMessage,
  lastCalledMethod,
  missingCallMessage,
  tidyOpaError
} from "../../src/fe/messages";

/** `onTheMainPage.onTable().iCheckRows({}, 2)` */
const CHECK_ROWS: FeStep[] = [
  { property: "onTheMainPage" },
  { property: "onTable" },
  { args: [] },
  { property: "iCheckRows" },
  { args: [{}, 2] }
];
/** `onTheMainPage.onTable()` */
const ON_TABLE: FeStep[] = CHECK_ROWS.slice(0, 3);

test.describe("tidyOpaError()", () => {
  test("drops the Callstack section and collapses repeated lines", () => {
    const message = "Failed\nline A\nline A\nline A\nline B\nCallstack:\n    at x (y.js:1:1)";
    expect(tidyOpaError(message)).toBe("Failed\nline A\n    (repeated 2x)\nline B");
  });

  test("drops embedded stack frames and the repeated Error line", () => {
    const message = "Exception thrown by the testcode:'Error: boom\n    at foo (bar.js:1:2)\nError: boom\nnext  \n";
    expect(tidyOpaError(message)).toBe("Exception thrown by the testcode:'Error: boom\nnext");
  });
});

test.describe("describeSteps()", () => {
  test("writes the statement as in the test", () => {
    expect(describeSteps(CHECK_ROWS)).toBe("onTheMainPage.onTable().iCheckRows({}, 2)");
  });
});

test.describe("lastCalledMethod()", () => {
  test("returns the name of the last called method", () => {
    expect(lastCalledMethod(CHECK_ROWS)).toBe("iCheckRows");
    expect(lastCalledMethod(ON_TABLE)).toBe("onTable");
  });

  test("returns undefined without calls", () => {
    expect(lastCalledMethod([{ property: "onTheMainPage" }, { property: "onTable" }])).toBeUndefined();
  });
});

test.describe("missingCallMessage()", () => {
  test("explains a trailing .and", () => {
    expect(missingCallMessage("When x.and", [...CHECK_ROWS, { property: "and" }], "and")).toBe(
      "playwright-ui5: When x.and ends with '.and' - add the next method call after it, or remove it"
    );
  });

  test("explains an accessor without a call", () => {
    expect(missingCallMessage("Then x", [], "onTable")).toContain(
      "onTable() only selects a part of the page, call one of its methods: ...onTable().<method>()"
    );
  });

  test("asks for a call otherwise", () => {
    expect(missingCallMessage("When x", [], "iPress")).toBe(
      "playwright-ui5: When x must end with a method call, for example ...iPress()"
    );
  });
});

test.describe("emptyStatementMessage()", () => {
  test("explains an accessor that was only called", () => {
    expect(emptyStatementMessage("then", "Then x", ON_TABLE)).toBe(
      "playwright-ui5: Then x checks nothing - onTable() only selects a part of the page, call one of its methods: ...onTable().<method>()"
    );
  });

  test("says that nothing was queued otherwise", () => {
    expect(emptyStatementMessage("when", "When x", CHECK_ROWS)).toBe(
      "playwright-ui5: When x does nothing - it queued no OPA action"
    );
    expect(emptyStatementMessage("then", "Then x", CHECK_ROWS)).toBe(
      "playwright-ui5: Then x checks nothing - it queued no OPA check"
    );
  });
});

test.describe("describeFrameUrl()", () => {
  test("drops the query string", () => {
    expect(describeFrameUrl("https://host.example/site?token=abc#Shell-home")).toBe(
      "https://host.example/site#Shell-home"
    );
  });

  test("returns strings that aren't URLs unchanged", () => {
    expect(describeFrameUrl("not a url")).toBe("not a url");
  });
});

test.describe("failureMessage()", () => {
  test("shows the error, the last log entries, and where the statement ran", () => {
    const log = [
      { ok: true, message: "a" },
      { ok: false, message: "b" }
    ];
    expect(failureMessage("When x", { error: "boom", log }, { topLevel: false, url: "https://h.example/x?q=1" })).toBe(
      "When x failed:\nboom\nOPA log (last entries):\n  ✔ a\n  ✘ b\nRan in an iframe: https://h.example/x"
    );
  });

  test("leaves out an empty log", () => {
    expect(failureMessage("Then x", { log: [] }, { topLevel: true, url: "https://h.example/" })).toBe(
      "Then x failed:\nunknown error\nRan in the top-level frame: https://h.example/"
    );
  });
});
