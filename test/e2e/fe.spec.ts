/* eslint-disable @typescript-eslint/no-explicit-any -- UI5 controls inside exec() callbacks are untyped. */
import { test, expect } from "@ahangl/playwright-ui5";
import { BOOK_PAGES as pages, GO_BUTTON, ROW, errorOf, expectErrorInSpecFile } from "./helpers";

test.describe("Fiori elements test library", () => {
  test("runs a list report journey: filter, check rows, and open the object page", async ({ ui5, fe }) => {
    await ui5.goTo("/index.html");
    const { When, Then } = fe.init(pages);

    await Then.onTheMainPage.iSeeThisPage();
    await Then.onTheMainPage.onTable().iCheckRows({}, 5);

    await When.onTheMainPage.onFilterBar().iChangeFilterField("Author", "Edgar Allan Poe").and.iExecuteSearch();
    await Then.onTheMainPage.onTable().iCheckRows({}, 2);
    await Then.onTheMainPage.onTable().iCheckRows({ "Book ID": "251" }, 1);

    await When.onTheMainPage.onTable().iPressRow({ "Book ID": "251" });
    await Then.onTheDetailPage.iSeeThisPage();
    await Then.onTheDetailPage.onHeader().iCheckTitle("The Raven");
    await Then.onTheDetailPage.onForm({ section: "General" }).iCheckField({ property: "stock" }, "333");
    expect(ui5.page.url()).toContain("#/Books(251)");
  });

  test("statements and the control API work together", async ({ ui5, fe }) => {
    await ui5.goTo("/index.html");
    const { When, Then } = fe.init(pages);
    await When.onTheMainPage.onFilterBar().iChangeSearchField("Raven").and.iExecuteSearch();
    await Then.onTheMainPage.onTable().iCheckRows({}, 1);
    expect(await ui5.controls(ROW)).toHaveLength(1);
  });

  test("Given statements run page actions as arrangements", async ({ ui5, fe }) => {
    await ui5.goTo("/index.html");
    const { Given, Then } = fe.init(pages);
    await Given.onTheMainPage.onFilterBar().iChangeSearchField("Raven").and.iExecuteSearch();
    await Then.onTheMainPage.onTable().iCheckRows({}, 1);
  });

  test("reports the OPA error and the failing statement", async ({ ui5, fe }) => {
    await ui5.goTo("/index.html");
    const { Then } = fe.init(pages, { timeout: 3_000 });
    const error = await errorOf(Then.onTheMainPage.onTable().iCheckRows({}, 99));
    expect(error?.message).toContain("Then onTheMainPage.onTable().iCheckRows({}, 99) failed");
    expectErrorInSpecFile(error);

    // The OPA queue is usable again after a failure.
    await Then.onTheMainPage.onTable().iCheckRows({}, 5);
  });

  test("exceptions inside sap.fe.test are reported without browser stack frames", async ({ ui5, fe }) => {
    // Like an app in live mode: the filter bar has no Go button, so iExecuteSearch() throws in OPA.
    await ui5.goTo("/index.html");
    const go = await ui5.control(GO_BUTTON);
    await go.exec((control: any) => control.setVisible(false));

    const { When } = fe.init(pages, { timeout: 3_000 });
    const error = await errorOf(When.onTheMainPage.onFilterBar().iExecuteSearch());
    expect(error?.message).toContain("no element with user-provided ID suffix 'btnSearch'");
    expect(error?.message).not.toMatch(/^\s*at\s/m);
    expectErrorInSpecFile(error);
  });

  test("statements that don't end with a method call fail", async ({ fe }) => {
    const { Then } = fe.init(pages);

    const missingCall = await errorOf((Then.onTheMainPage.onTable() as any).iCheckRows);
    expect(missingCall?.message).toContain(
      "Then onTheMainPage.onTable().iCheckRows must end with a method call, for example ...iCheckRows()"
    );
    expectErrorInSpecFile(missingCall);

    const trailingAnd = await errorOf((Then.onTheMainPage.onTable().iCheckRows({}, 5) as any).and);
    expect(trailingAnd?.message).toContain("Then onTheMainPage.onTable().iCheckRows({}, 5).and ends with '.and'");

    const pageOnly = await errorOf(Then.onTheMainPage);
    expect(pageOnly?.message).toContain("Then onTheMainPage must end with a method call");

    // An accessor without parentheses: adding them alone would still check nothing.
    const accessor = await errorOf((Then.onTheMainPage as any).onTable);
    expect(accessor?.message).toContain(
      "Then onTheMainPage.onTable must end with a method call - onTable() only selects a part of the page"
    );
  });

  test("statements that queue no OPA action or check fail", async ({ ui5, fe }) => {
    await ui5.goTo("/index.html");
    const { When, Then } = fe.init(pages);

    const table = await errorOf(Then.onTheMainPage.onTable());
    expect(table?.message).toContain(
      "Then onTheMainPage.onTable() checks nothing - onTable() only selects a part of the page"
    );
    expectErrorInSpecFile(table);

    const filterBar = await errorOf(When.onTheMainPage.onFilterBar());
    expect(filterBar?.message).toContain("When onTheMainPage.onFilterBar() does nothing");

    // The next statement still runs normally.
    await Then.onTheMainPage.onTable().iCheckRows({}, 5);
  });

  test("unknown page names fail fast", async ({ fe }) => {
    const { When } = fe.init(pages);
    expect(() => (When as any).onTheWrongPage).toThrow(/unknown page 'onTheWrongPage'/);
  });

  test("invalid page configs fail fast", async ({ fe }) => {
    expect(() => fe.init({ onTheMainPage: { Report: {} } } as any)).toThrow(
      'playwright-ui5: invalid page config {"Report":{}} - expected { ListReport | ObjectPage | Shell: {...} }'
    );
  });

  test("methods that the page object doesn't have fail at the test line", async ({ ui5, fe }) => {
    await ui5.goTo("/index.html");
    const { Then } = fe.init(pages);
    const error = await errorOf((Then.onTheMainPage as any).iDoNotExist());
    expect(error?.message).toContain(
      "Then onTheMainPage.iDoNotExist() failed:\n'onTheMainPage.iDoNotExist' is not defined on then"
    );
    expectErrorInSpecFile(error);
  });

  test("runs inside the app iframe", async ({ ui5, fe, page }) => {
    await page.goto("/test/iframe.html");
    const { When, Then } = fe.init(pages);
    await When.onTheMainPage.onFilterBar().iChangeFilterField("Author", "Emily Brontë").and.iExecuteSearch();
    await Then.onTheMainPage.onTable().iCheckRows({}, 1);
    await When.onTheMainPage.onTable().iPressRow({ "Book ID": "201" });
    await Then.onTheDetailPage.onHeader().iCheckTitle("Wuthering Heights");
    expect((await ui5.appFrame()).url()).toContain("#/Books(201)");
  });
});
