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
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(5000);
  await page.goto("http://127.0.0.1:" + address.port);
  const dialog = page.getByRole("dialog");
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
  for (const status of stages.slice(1)) {
    await row.click();
    await dialog.getByLabel("Status").selectOption(status);
    await dialog
      .getByLabel("Update", { exact: true })
      .fill("Moving to " + status);
    await dialog.getByRole("button", { name: "Save update" }).click();
    if (status !== "Resolved") await expect(row).toContainText(status);
  }
  await expect(page.getByText("Operational")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Incidents", exact: true }).click();
  await page.getByLabel("Search incidents").fill("orders");
  await page.getByLabel("Status filter").selectOption("Resolved");
  await row.click();
  await expect(dialog.getByRole("listitem")).toHaveCount(5);
  await expect(dialog.getByText("Moving to Resolved")).toBeVisible();
});
