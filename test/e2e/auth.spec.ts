import fs from "node:fs";
import path from "node:path";
import { test, expect, ias, login } from "@ahangl/playwright-ui5";
import type { BrowserContext } from "@playwright/test";

/**
 * Simulates how SAP Build Work Zone redirects to the SAP IAS login (optionally through the XSUAA IdP
 * selection page) and back, entirely with request routing. All hosts use the reserved `.test` TLD and
 * every other request is aborted, so nothing ever leaves the machine.
 * The page does the redirects itself, because Playwright doesn't route requests that follow a fulfilled 302.
 */
const WORKZONE = "https://workzone.example.test";
const SITE = `${WORKZONE}/site`;
const IAS = "https://ias.example.test";
const XSUAA = "https://xsuaa.example.test";
const USER = { username: "tester@example.com", password: "secret" };

type Flow = "onepage" | "identifier-first";

async function fakeLandscape(context: BrowserContext, options: { flow: Flow; idpSelection?: boolean }) {
  const html = (body: string, headers: Record<string, string> = {}) => ({
    status: 200,
    contentType: "text/html",
    headers,
    body: `<!doctype html><html><body>${body}</body></html>`
  });
  const redirect = (location: string, headers: Record<string, string> = {}) =>
    html(`<script>location.replace(${JSON.stringify(location)})</script>`, headers);
  const form = (fields: string, error = "") =>
    html(`<form method="post" action="${IAS}/saml2/idp/sso">${fields}
      <button id="logOnFormSubmit" type="submit">Continue</button>${error}</form>`);

  // Registered first, so it has the lowest priority: block everything that isn't explicitly faked.
  await context.route("**/*", (route) => route.abort());

  await context.route(`${WORKZONE}/**`, (route) => {
    const req = route.request();
    if (new URL(req.url()).pathname === "/callback") {
      return route.fulfill(redirect(SITE, { "set-cookie": "WZSESSION=ok; Path=/; Secure; HttpOnly" }));
    }
    const cookie = req.headers()["cookie"] ?? "";
    if (cookie.includes("WZSESSION=ok")) return route.fulfill(html(`<div id="shell">Work Zone home</div>`));
    return route.fulfill(redirect(options.idpSelection ? `${XSUAA}/login` : `${IAS}/saml2/idp/sso`));
  });
  await context.route(`${XSUAA}/**`, (route) =>
    route.fulfill(
      html(`<a href="${IAS}/saml2/idp/sso?idp=other.example.test">Other</a>
            <a href="${IAS}/saml2/idp/sso?idp=tenant.example.test">Tenant IAS</a>`)
    )
  );
  await context.route(`${IAS}/**`, (route) => {
    const req = route.request();
    if (req.method() === "GET") {
      return route.fulfill(
        options.flow === "onepage"
          ? form(`<input id="j_username" name="j_username"><input id="j_password" name="j_password" type="password">`)
          : form(`<input id="j_username" name="j_username">`)
      );
    }
    const data = new URLSearchParams(req.postData() ?? "");
    const username = data.get("j_username");
    const password = data.get("j_password");
    if (password === null) {
      // Identifier-first flow: the second page asks for the password.
      return route.fulfill(
        form(
          `<input type="hidden" name="j_username" value="${username}"><input id="j_password" name="j_password" type="password">`
        )
      );
    }
    if (username === USER.username && password === USER.password) {
      return route.fulfill(redirect(`${WORKZONE}/callback`));
    }
    return route.fulfill(
      form(
        `<input id="j_username" name="j_username"><input id="j_password" name="j_password" type="password">`,
        `<div id="logOnFormErrorMessage">Sorry, we could not authenticate you. Try again.</div>`
      )
    );
  });
}

test.describe("SAP IAS authentication", () => {
  test("logs in with a one-page form and stores the session", async ({ page, context }, testInfo) => {
    await fakeLandscape(context, { flow: "onepage" });
    const statePath = testInfo.outputPath("state.json");
    await login(page, { url: SITE, provider: ias(), credentials: USER, storageStatePath: statePath });

    await expect(page.locator("#shell")).toHaveText("Work Zone home");
    const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
    expect(state.cookies.map((c: { name: string }) => c.name)).toContain("WZSESSION");
    expect(path.isAbsolute(statePath)).toBe(true);
  });

  test("timeout: 0 means no limit", async ({ page, context }) => {
    await fakeLandscape(context, { flow: "onepage" });
    const started = Date.now();
    // Becomes true only after 2 s: with a limit of 0 ms, login() would give up.
    const isLoggedIn = async () => new URL(page.url()).origin === new URL(SITE).origin && Date.now() - started > 2_000;
    await login(page, { url: SITE, provider: ias({ isLoggedIn }), credentials: USER, timeout: 0 });
    await expect(page.locator("#shell")).toBeVisible();
  });

  test("logs in with the identifier-first flow (username, continue, password)", async ({ page, context }) => {
    await fakeLandscape(context, { flow: "identifier-first" });
    await login(page, { url: SITE, provider: ias(), credentials: USER });
    await expect(page.locator("#shell")).toBeVisible();
  });

  test("picks the configured IdP on the XSUAA selection page", async ({ page, context }) => {
    await fakeLandscape(context, { flow: "onepage", idpSelection: true });
    await login(page, { url: SITE, provider: ias({ idpDomain: "tenant.example.test" }), credentials: USER });
    await expect(page.locator("#shell")).toBeVisible();
  });

  test("reports the IdP error message for wrong credentials", async ({ page, context }) => {
    await fakeLandscape(context, { flow: "onepage" });
    await expect(
      login(page, { url: SITE, provider: ias(), credentials: { ...USER, password: "wrong" }, timeout: 5_000 })
    ).rejects.toThrow(/did not complete: Sorry, we could not authenticate you/);
  });

  test("skipPasswordlessSetup: true sets the opt-out cookie of the passwordless setup page", async ({
    page,
    context
  }) => {
    await fakeLandscape(context, { flow: "onepage" });
    await login(page, { url: SITE, provider: ias({ skipPasswordlessSetup: true }), credentials: USER });
    const names = (await context.cookies(IAS)).map((cookie) => cookie.name);
    expect(names).toContain("__HOST-skipPasswordlessAuthnDeviceConfig");
  });

  test("doesn't set the opt-out cookie by default", async ({ page, context }) => {
    await fakeLandscape(context, { flow: "onepage" });
    await login(page, { url: SITE, provider: ias(), credentials: USER });
    const names = (await context.cookies(IAS)).map((cookie) => cookie.name);
    expect(names).not.toContain("__HOST-skipPasswordlessAuthnDeviceConfig");
  });

  test("fails when neither a login form nor the application appears", async ({ page, context }) => {
    await fakeLandscape(context, { flow: "onepage" });
    // Registered last, so it wins: the IdP shows a page without a login form.
    await context.route(`${IAS}/**`, (route) =>
      route.fulfill({ contentType: "text/html", body: "<!doctype html><p>Down for maintenance</p>" })
    );
    await expect(login(page, { url: SITE, provider: ias(), credentials: USER, timeout: 2_000 })).rejects.toThrow(
      `playwright-ui5 (ias): neither a login form nor the application appeared for ${SITE}`
    );
  });

  test("rejects a relative URL with a clear message", async ({ page }) => {
    await expect(
      login(page, { url: "site/launchpad?sap-language=en#Shell-home", provider: ias(), credentials: USER })
    ).rejects.toThrow(
      'login() needs an absolute url, got "site/launchpad?sap-language=en#Shell-home"; build it with new URL(path, baseURL).href'
    );
    expect(page.url()).toBe("about:blank"); // fails before opening anything
  });

  test("does nothing when the session is still valid", async ({ page, context }) => {
    await fakeLandscape(context, { flow: "onepage" });
    await context.addCookies([{ name: "WZSESSION", value: "ok", url: WORKZONE }]);
    await login(page, { url: SITE, provider: ias(), credentials: USER });
    await expect(page.locator("#shell")).toBeVisible();
    expect(page.url()).toBe(SITE);
  });
});
