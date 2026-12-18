import { test } from "node:test";
import dns from "node:dns/promises";
import { once } from "node:events";
import { chromium, expect } from "@playwright/test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { app } from "./app.ts";
import { stages } from "../domain.ts";
import { Incident, Service } from "./models.ts";

test("report, advance, resolve, reload and search from a mobile browser", async (t) => {
  const db = await MongoMemoryServer.create();
  t.after(async () => {
    await mongoose.disconnect();
    await db.stop();
  });
  await mongoose.connect(db.getUri("browser"));
  const server = app.listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
  });
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No test port");
  const browser = await chromium.launch(
    process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {},
  );
  t.after(() => browser.close());
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto("http://127.0.0.1:" + address.port);
  await page.getByRole("heading", { name: "Welcome back" }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 768, 1360]) {
    await page.setViewportSize({ width, height: 820 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  if (process.env.CAPTURE_DEMO === "1") {
    await page.screenshot({ path: "docs/sign-in.png", fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const secret = page.getByLabel("Password", { exact: true });
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(secret).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(secret).toHaveAttribute("type", "password");
  const dialog = page.getByRole("dialog");
  const email = "reviewer@example.test";
  const password = "temporary-test-user";
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  await expect(page.getByText("Use 10 to 128 characters.")).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.route("**/api/auth/register", (route) => route.abort(), {
    times: 1,
  });
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Cannot reach the server",
  );
  await page.route(
    "**/api/auth/register",
    (route) =>
      route.fulfill({
        status: 503,
        json: {
          code: "SETUP_PENDING",
          error: "Account created. Sign in again to finish setup.",
        },
      }),
    { times: 1 },
  );
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Sign in again to finish setup",
  );
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: "Add service" }).click();
  await dialog.getByLabel("Service name").fill("Orders");
  await dialog.getByLabel("Health check").selectOption("manual");
  await dialog.getByRole("button", { name: "Add service" }).click();
  await page.getByRole("button", { name: "Report incident" }).click();
  await dialog.getByRole("button", { name: "Report incident" }).click();
  await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(4);
  await dialog.getByLabel("Title").fill("a".repeat(121));
  await dialog.getByRole("button", { name: "Report incident" }).click();
  await expect(
    dialog.getByText("Use no more than 120 characters."),
  ).toBeVisible();
  await dialog.getByLabel("Title").fill("Order timeout");
  await dialog.getByLabel("Owner").fill("Sam");
  await dialog.getByLabel("Orders").check();
  await dialog.getByLabel("Description").fill("Confirmation timed out");
  let reportWrites = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && new URL(r.url()).pathname === "/api/incidents")
      reportWrites++;
  });
  await dialog.locator("form").evaluate((form) => {
    const editor = form as HTMLFormElement;
    editor.requestSubmit();
    editor.requestSubmit();
  });
  await expect(page.getByText("Degraded")).toBeVisible();
  expect(reportWrites).toBe(1);
  const row = page.locator(".incident").filter({ hasText: "Order timeout" });
  const otherTab = await context.newPage();
  otherTab.setDefaultTimeout(5000);
  await otherTab.goto(page.url());
  await otherTab
    .locator(".incident")
    .filter({ hasText: "Order timeout" })
    .click();
  const stale = otherTab.getByRole("dialog");
  await stale.getByLabel("Status").selectOption("Investigating");
  await stale.getByLabel("Update", { exact: true }).fill("Stale submission");
  for (const status of stages.slice(1)) {
    await row.click();
    await dialog.getByLabel("Status").selectOption(status);
    await dialog
      .getByLabel("Update", { exact: true })
      .fill("Moving to " + status);
    await dialog.getByRole("button", { name: "Save update" }).click();
    if (status !== "Resolved") await expect(row).toContainText(status);
    if (status === "Investigating") {
      await stale.getByRole("button", { name: "Save update" }).click();
      await expect(stale.getByRole("alert")).toContainText(
        "This incident changed",
      );
      await expect(stale.getByLabel("Update", { exact: true })).toHaveValue(
        "Stale submission",
      );
      await stale
        .getByRole("button", { name: "Review latest incident" })
        .click();
      await expect(stale.getByText("Moving to Investigating")).toBeVisible();
      await expect(stale.getByLabel("Update", { exact: true })).toHaveValue(
        "Stale submission",
      );
      await expect(stale.getByLabel("Status")).toHaveValue("Investigating");
      await expect(stale.getByText(/Draft preserved/)).toBeVisible();
      await otherTab.close();
    }
  }
  await expect(page.getByText("None open", { exact: true })).toBeVisible();
  await expect(page.getByText(/Manual only · 0 open/)).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Incidents", exact: true }).click();
  await page.getByLabel("Search incidents").fill("orders");
  await page.getByLabel("Status filter").selectOption("Resolved");
  await row.click();
  await expect(dialog.getByRole("listitem")).toHaveCount(5);
  await expect(dialog.getByText("Moving to Resolved")).toBeVisible();
  await dialog.getByLabel("Close").click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Services", exact: true }).click();
  const serviceRequests: string[] = [];
  page.on("request", (r) => serviceRequests.push(new URL(r.url()).pathname));
  await expect(page.getByText("Not configured")).toBeVisible();
  // UI fixture only: never contact a third party during browser tests.
  const endpoint = "https://example.com/health";
  await page.route(
    "**/api/monitor/preview",
    (route) =>
      route.fulfill({ json: { ok: true, ms: 42, code: 204, at: new Date() } }),
    { times: 1 },
  );
  await page.getByRole("button", { name: "Set up a monitor" }).click();
  await dialog.getByLabel("Service name").fill("Billing");
  const url = dialog.getByLabel("Health endpoint URL");
  await url.fill("demo");
  await dialog.getByRole("button", { name: "Add service" }).click();
  await expect(dialog.getByText(/Use a public HTTPS URL/)).toBeVisible();
  await url.fill("https://localhost/health");
  await expect(
    dialog.getByRole("button", { name: "Test connection" }),
  ).toBeDisabled();
  await dialog.getByRole("button", { name: "Add service" }).click();
  await expect(dialog.getByText(/Use a public HTTPS URL/)).toBeVisible();
  await url.fill(endpoint);
  if (process.env.CAPTURE_ENDPOINT === "1")
    await dialog.screenshot({ path: "docs/add-service.png" });
  await dialog.getByRole("button", { name: "Test connection" }).click();
  await expect(dialog.getByText("Passed · HTTP 204 · 42 ms")).toBeVisible();
  await dialog.getByLabel("Health check").selectOption("demo");
  await expect(dialog.getByText(/Simulation only/)).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Test connection" }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "Add service" }).click();
  const run = page.getByRole("button", { name: "Check now" });
  await run.click();
  await expect(page.getByText("1 of 1 passed", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Simulate outage" }).click();
  await run.click();
  await run.click();
  await expect(page.getByText("Outage", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Restore demo API" }).click();
  await run.click();
  await expect(page.getByText("None open", { exact: true })).toHaveCount(2);
  await expect(page.getByText("Simulation · Local demo API")).toBeVisible();
  await expect(page.getByText("3 of 6 passed", { exact: false })).toBeVisible();
  expect(serviceRequests).not.toContain("/api/incidents");
  expect(serviceRequests).not.toContain("/api/activity");
  if (process.env.CAPTURE_DEMO === "1") {
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.screenshot({ path: "docs/monitor.png", fullPage: true });
  }
  await Service.updateOne(
    { name: "Billing" },
    {
      $set: {
        checks: Array.from({ length: 60 }, (_, i) => ({
          at: new Date(Date.now() - (59 - i) * 60000),
          ms: i + 1,
          ok: true,
          code: 200,
        })),
      },
    },
  );
  await page.setViewportSize({ width: 360, height: 844 });
  await page.getByRole("button", { name: "Refresh data" }).click();
  const history = page.getByText("Inspect check history (60)");
  await history.press("Enter");
  await expect(page.locator(".checkDetails tbody tr")).toHaveCount(60);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.locator(".checkDetails tbody tr").first()).toBeFocused();
  await expect(
    page.locator(".checkDetails tbody tr").first(),
  ).toHaveAccessibleName(/passed, HTTP 200, 60 milliseconds/);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  await page.getByRole("button", { name: "Incidents", exact: true }).click();
  const recovery = page
    .locator(".incident")
    .filter({ hasText: "Billing is unavailable" });
  await expect(recovery).toContainText("Resolved");
  await recovery.click();
  await expect(
    dialog.getByText("Recovered after two successful checks."),
  ).toBeVisible();
  await dialog.getByLabel("Close").click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Email address").fill("demo@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Include fictional services and incidents").check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".incident")).toHaveCount(3);
  await expect(page.locator(".bars strong")).toHaveCount(7);
  await expect(page.getByText("Billing")).toHaveCount(0);
  if (process.env.CAPTURE_DEMO === "1") {
    await page.setViewportSize({ width: 1440, height: 1050 });
    await page.mouse.move(0, 0);
    await page.screenshot({ path: "docs/overview.png", fullPage: true });
  }
  for (const width of [360, 390, 700, 1024]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  const bars = page.locator('.bars [role="listitem"]');
  await bars.first().focus();
  for (let i = 0; i < 7; i++) {
    await expect(bars.nth(i)).toBeFocused();
    await expect(bars.nth(i)).toHaveAccessibleName(/incidents? opened/);
    await page.keyboard.press("Tab");
  }
  await page.getByLabel("Severity filter").selectOption("P0");
  await expect(page.locator(".incident")).toHaveCount(1);
  await expect(page.locator(".incident b")).toHaveText("P0");
  const checkout = await Service.findOne({ name: "Checkout API" }).orFail();
  await Incident.collection.insertMany(
    Array.from({ length: 110 }, (_, index) => ({
      title: "Additional report " + index,
      accountId: checkout.accountId,
      owner: "Demo",
      status: "Reported",
      services: [checkout._id],
      severity: "P3",
      createdAt: new Date(Date.now() + index),
      timeline: [{ at: new Date(), note: "Example", status: "Reported" }],
    })),
  );
  const pages: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/incidents") pages.push(r.url());
  });
  await page.getByRole("button", { name: "Incidents", exact: true }).click();
  await expect(page.locator(".incident")).toHaveCount(25);
  expect(pages).toHaveLength(1);
  await page.getByRole("button", { name: "Load more incidents" }).click();
  await expect(page.locator(".incident")).toHaveCount(50);
  expect(pages).toHaveLength(2);
  expect(pages[1]).toContain("after=");
  await page.getByLabel("Search incidents").fill("Card authorizations");
  await expect(page.locator(".incident")).toHaveCount(1);
  await expect(page.locator(".incident")).toContainText("Card authorizations");
  await page.getByRole("button", { name: "Overview" }).click();
  await expect(
    page.locator(".stats article").first().locator("strong"),
  ).toHaveText("113");
  await expect(page.locator(".incident")).toHaveCount(5);
  // Hold the first refresh until a newer result has rendered.
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const delayed = page.waitForRequest("**/api/overview?*");
  await page.route(
    "**/api/overview?*",
    async (route) => {
      await gate;
      await route
        .fulfill({
          json: {
            total: 0,
            healthy: 0,
            active: 900,
            critical: 0,
            mttr: null,
            days: [],
          },
        })
        .catch(() => {});
    },
    { times: 1 },
  );
  const reload = page.getByRole("button", { name: "Refresh data" });
  await reload.click();
  const oldRequest = await delayed;
  const canceled = page.waitForEvent("requestfailed", {
    predicate: (r) => r === oldRequest,
    timeout: 5000,
  });
  const latest = page.waitForResponse("**/api/overview?*");
  await reload.click();
  await latest;
  await canceled;
  release();
  await expect(
    page.locator(".stats article").first().locator("strong"),
  ).toHaveText("113");

  // Exercise the real save route without depending on a public DNS resolver.
  // This isolated Express instance does not run the background scheduler.
  t.mock.method(dns, "lookup", async () => [{ address: "1.1.1.1", family: 4 }]);
  await page.getByRole("button", { name: "Services", exact: true }).click();
  const add = page.getByRole("button", { name: "Add service", exact: true });
  await add.click();
  await dialog.getByLabel("Service name").fill("Example health");
  await url.fill(endpoint);
  await dialog.getByRole("button", { name: "Add service" }).click();
  await expect(dialog).toHaveCount(0);
  const saved = await Service.findOne({ endpoint }).orFail();
  expect(saved.registeredEndpoint).toBe(true);
  expect(saved.checks).toBeUndefined();
  await page.reload();
  await page.getByRole("button", { name: "Services", exact: true }).click();
  await expect(
    page.getByText("External HTTPS", { exact: false }),
  ).toContainText(endpoint);
  await add.click();
  await url.fill(endpoint);
  await expect(
    dialog.getByText("This endpoint already has a monitor."),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Test connection" }),
  ).toBeDisabled();
});
