import { test, expect } from "@playwright/test";

// Controls of the fixture app's books list report.
export const GO_BUTTON = { controlType: "sap.m.Button", properties: { text: "Go" } };
export const AUTHOR_FILTER = { controlType: "sap.ui.mdc.FilterField", properties: { label: "Author" } };
export const ROW = { controlType: "sap.m.ColumnListItem" };
export const TABLE = { controlType: "sap.m.Table" };

/** Page objects of the books list report and object page. */
export const BOOK_PAGES = {
  onTheMainPage: { ListReport: { appId: "fixture.books", componentId: "BooksList", contextPath: "/Books" } },
  onTheDetailPage: { ObjectPage: { appId: "fixture.books", componentId: "BooksObjectPage", contextPath: "/Books" } }
} as const;

/** Page object of the authors object page. */
export const AUTHOR_PAGES = {
  onTheAuthorPage: { ObjectPage: { appId: "fixture.books", componentId: "AuthorsObjectPage", contextPath: "/Authors" } }
} as const;

/** The error that `promise` rejects with, or `undefined` if it resolves. */
export function errorOf(promise: unknown): Promise<Error | undefined> {
  return Promise.resolve(promise).then(
    () => undefined,
    (e: Error) => e
  );
}

/**
 * Asserts that the error's first stack frame is in the running spec file. Playwright shows the
 * source snippet of that frame in its report, so the error points at the test's own line.
 */
export function expectErrorInSpecFile(error: Error | undefined): void {
  expect(error, "the call should have failed").toBeInstanceOf(Error);
  const firstFrame = error?.stack?.split("\n").find((line) => /^\s+at\s/.test(line));
  expect(firstFrame, `first stack frame of:\n${error?.stack}`).toContain(`${test.info().file}:`);
}
