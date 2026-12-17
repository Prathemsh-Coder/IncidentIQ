import { test } from "node:test";
import { once } from "node:events";
import { chromium, expect } from "@playwright/test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { app } from "./app.ts";
import { stages } from "../domain.ts";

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
  if (process.env.CAPTURE_DEMO === "1") {
    await page.setViewportSize({ width: 1360, height: 820 });
    await page.getByRole("heading", { name: "Welcome back" }).waitFor();
    await page.screenshot({ path: "docs/sign-in.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
  }
  const dialog = page.getByRole("dialog");
  const email = "reviewer@example.test";
  const password = "temporary-test-user";
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: "Add service" }).click();
  await dialog.getByLabel("Service name").fill("Orders");
  await dialog.getByRole("button", { name: "Add service" }).click();
  await page.getByRole("button", { name: "Report incident" }).click();
  await dialog.getByLabel("Title").fill("Order timeout");
  await dialog.getByLabel("Owner").fill("Sam");
  await dialog.getByLabel("Orders").check();
  await dialog.getByLabel("Description").fill("Confirmation timed out");
  await dialog.getByRole("button", { name: "Report incident" }).click();
  await expect(page.getByText("Degraded")).toBeVisible();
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
      await otherTab.close();
    }
  }
  await expect(page.getByText("Operational")).toBeVisible();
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
  await page.getByRole("button", { name: "Set up a monitor" }).click();
  await dialog.getByLabel("Service name").fill("Billing");
  await dialog.getByLabel("Health check").selectOption("demo");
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
  await expect(page.getByText("Operational", { exact: true })).toHaveCount(2);
  await expect(page.getByText("3 of 6 passed", { exact: false })).toBeVisible();
  if (process.env.CAPTURE_DEMO === "1") {
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.screenshot({ path: "docs/monitor.png", fullPage: true });
  }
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
    await page.screenshot({ path: "docs/overview.png", fullPage: true });
  }
  for (const width of [360, 390, 700, 1024]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
});
