import { test, expect } from "@playwright/test";
for (const [name, width, height] of [
  ["desktop", 1440, 900],
  ["phone", 390, 844],
] as const) {
  test(
    name + " opens an external link and confirms only after approval",
    async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height });
      // Serve only the referring page in the fixture. The actual app, API and
      // checkout use the configured server and Chromium's real navigation headers.
      const referrer = "https://links.example.test/shared";
      const home = new URL("/", baseURL).href;
      await page.route(referrer, (route) =>
        route.fulfill({
          contentType: "text/html",
          body: '<a href="' + home + '">Open Twiggy</a>',
        }),
      );
      await page.goto(referrer);
      await page.unroute(referrer);
      // Some Chromium builds omit browser-managed headers from Playwright's
      // request events. Also exercise the exact headers against the server.
      const direct = await page.request.get(home, {
        headers: {
          "Sec-Fetch-Site": "cross-site",
          "Sec-Fetch-Mode": "navigate",
          "Sec-Fetch-Dest": "document",
          Referer: referrer,
        },
      });
      expect(direct.status()).toBe(200);
      expect(direct.headers()["content-type"]).toContain("text/html");
      const opened = page.waitForResponse(
        (r) => r.url() === home && r.request().isNavigationRequest(),
      );
      await page.getByRole("link", { name: "Open Twiggy" }).click();
      const response = await opened;
      expect(response.status()).toBe(200);
      const spicy = page.getByRole("button", { name: /Something spicy/ });
      await expect(spicy).toBeEnabled();
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({ path: "test-results/" + name + ".png" });
      await spicy.click();
      await expect(page.getByText("Order preview")).toBeVisible();
      await expect(
        page.getByText(/1 × Mysore Masala Dosa.*Sweet Corner/),
      ).toBeVisible();
      if (width < 600) {
        await page.getByLabel("Open cart").click();
        await expect(
          page.getByRole("dialog").getByText("₹272").first(),
        ).toBeVisible();
        await page.getByLabel("Close").click();
      }
      await page.getByRole("button", { name: /Yes, place order/ }).click();
      await expect(
        page.locator(".copy").filter({ hasText: "Order placed for ₹272" }),
      ).toBeVisible();
      await expect(page.locator(".tracking")).toContainText("PLACED");
      await expect(page.locator(".tracking")).toContainText("ACCEPTED", {
        timeout: 26000,
      });
      await page.getByLabel("Orders").click();
      await page.getByRole("button", { name: "Cancel order" }).click();
      await expect(page.getByText("Your order is cancelled.")).toBeVisible();
    },
  );
}
test("creates an account and saves a profile", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: /Something spicy/ }),
  ).toBeEnabled();
  await page.getByLabel("Account").click();
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Email").fill(crypto.randomUUID() + "@example.test");
  await page.getByLabel("Password").fill(crypto.randomUUID());
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByText("Preferences", { exact: true }).click();
  await page.getByRole("combobox", { name: "Diet" }).selectOption("jain");
  await page.getByText("Save preferences").click();
  await expect(page.getByRole("button", { name: "Jain" })).toBeVisible();
});
