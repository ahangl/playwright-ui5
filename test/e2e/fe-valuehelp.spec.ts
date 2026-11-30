import { test, expect } from "@ahangl/playwright-ui5";
import { discardAuthorDraft } from "./fixture-data";
import { AUTHOR_PAGES as pages } from "./helpers";

// Each test edits its own author: parallel tests on the same draft get in each other's way.
const hosts = [
  { name: "standalone", url: "/index.html", author: "11111111-1111-4111-8111-111111111111" },
  { name: "iframe (Work Zone)", url: "/test/iframe.html", author: "44444444-4444-4444-8444-444444444444" },
  {
    name: "FLP sandbox (embedded)",
    url: "/test/flpSandbox.html#Books-display",
    author: "55555555-5555-4555-8555-555555555555"
  }
];

test.describe("object page field with a value list", () => {
  for (const host of hosts) {
    test(`iChangeField() sets the value in edit mode: ${host.name}`, async ({ ui5, fe, request }) => {
      await discardAuthorDraft(request, host.author);
      await ui5.goTo(host.url);
      await ui5.goTo({
        route: "AuthorsObjectPage",
        params: { key: `ID=${host.author},IsActiveEntity=true` }
      });
      const { When, Then } = fe.init(pages);
      await Then.onTheAuthorPage.iSeeThisPage();
      await When.onTheAuthorPage.onHeader().iExecuteEdit();
      await When.onTheAuthorPage.onForm("Author Details").iChangeField("Genre", "mystery");
      await Then.onTheAuthorPage.onForm("Author Details").iCheckField("Genre", "Mystery");
    });
  }

  test("iChangeField() sets the value in create mode", async ({ ui5, fe }) => {
    await ui5.goTo("/index.html");
    await ui5.goTo({ route: "AuthorsList" });
    const { When, Then } = fe.init({
      ...pages,
      onTheAuthorsList: { ListReport: { appId: "fixture.books", componentId: "AuthorsList", contextPath: "/Authors" } }
    });
    await When.onTheAuthorsList.onTable().iExecuteCreate();
    await Then.onTheAuthorPage.iSeeThisPage();
    await When.onTheAuthorPage.onForm("Author Details").iChangeField("Genre", "mystery");
    await Then.onTheAuthorPage.onForm("Author Details").iCheckField("Genre", "Mystery");
  });

  test("enterText() on the mdc field, then Tab, sets the value too", async ({ ui5, fe, request }) => {
    const author = "66666666-6666-4666-8666-666666666666";
    await discardAuthorDraft(request, author);
    await ui5.goTo("/index.html");
    await ui5.goTo({ route: "AuthorsObjectPage", params: { key: `ID=${author},IsActiveEntity=true` } });
    const { When, Then } = fe.init(pages);
    await When.onTheAuthorPage.onHeader().iExecuteEdit();

    // The form label isn't "labelFor" the mdc field itself, so select it by the end of its stable id.
    const genre = { controlType: "sap.ui.mdc.Field", id: /::FormElement::DataField::genre_code::Field-edit$/ };
    await ui5.control(genre).enterText("mystery");
    await (await ui5.locator({ ...genre, interaction: "focus" })).press("Tab");
    await ui5.waitForUI5();

    await expect(ui5.control(genre)).toHaveUI5Property("value", "mystery");
    await Then.onTheAuthorPage.onForm("Author Details").iCheckField("Genre", "Mystery");
  });
});
