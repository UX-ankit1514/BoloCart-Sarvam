// Typed path with two signed-in phones (PRD §32.5). Works with any voice provider: typing uses the
// rule-based parser and never calls an AI.
import { expect, test } from "@playwright/test";
import { signIn, stockOf } from "./helpers";

test("typed order → owner queue → owner edit → one bill → stock and WhatsApp text", async ({ browser }) => {
  const owner = await signIn(browser, "Owner · Ramesh");
  const riceBefore = await stockOf(owner, "rice-loose");
  const cokeBefore = await stockOf(owner, "diet-coke-500ml");
  await owner.goto("/owner");

  const helper = await signIn(browser, "Helper · Rahul");
  await helper.getByRole("button", { name: "Type", exact: true }).click();
  await helper.getByLabel(/Items, a change, or an answer/).fill("aadha kilo chawal aur ek Diet Coke");
  await helper.getByRole("button", { name: "Apply" }).click();
  await expect(helper.getByRole("button", { name: /500 g of Rice/ })).toBeVisible();
  await expect(helper.getByRole("group", { name: "Quantity of Diet Coke 500 ml" })).toBeVisible();
  await helper.getByRole("button", { name: "Send to owner" }).click();
  await expect(helper.getByText("Sent to owner", { exact: true })).toBeVisible();
  const orderLabel = (await helper.getByText(/^Order #\d{4}/).first().textContent())!.match(/#\d{4}/)![0];

  // The queue updates by itself and names the helper.
  const card = owner.locator("li", { hasText: `Order ${orderLabel}` });
  await expect(card).toContainText("Rahul");
  await expect(card).toContainText("Rice 500 g, Diet Coke × 1");
  await card.getByRole("link", { name: "Review bill" }).click();
  await owner.getByRole("button", { name: /Increase Diet Coke/ }).click();
  await expect(owner.locator(".dock-panel")).toContainText("₹200");
  await owner.getByRole("button", { name: "Finalize bill" }).dblclick();
  await expect(owner.getByText("Bill saved and stock updated.")).toBeVisible();
  await expect(owner.getByRole("article").locator(".text-price")).toHaveText("₹200");

  // Sharing opens click-to-chat; window.open is captured so nothing leaves the browser. It can be retried.
  await owner.evaluate(() => {
    const w = window as Window & { openedUrls?: string[] };
    w.openedUrls = [];
    w.open = (url?: string | URL) => (w.openedUrls!.push(String(url)), null);
  });
  for (let i = 0; i < 2; i++) {
    await owner.getByRole("button", { name: "WhatsApp" }).click();
    await owner.getByRole("button", { name: "Choose contact in WhatsApp" }).click();
  }
  const opened = await owner.evaluate(() => (window as Window & { openedUrls?: string[] }).openedUrls ?? []);
  expect(opened).toHaveLength(2);
  const text = new URL(opened[0]).searchParams.get("text") ?? "";
  expect(text).toMatch(/^🧾 \*Sharma Kirana Store\*\n/);
  expect(text).toContain("500 g × ₹200.00/kg = *₹100.00*");
  expect(text).toContain("*Grand Total: ₹200.00*");

  await helper.goto("/helper/orders");
  await expect(helper.locator("li", { hasText: `Order ${orderLabel}` }).getByText("Finalized")).toBeVisible();
  expect(await stockOf(owner, "rice-loose")).toBe(riceBefore - 500);
  expect(await stockOf(owner, "diet-coke-500ml")).toBe(cokeBefore - 2);
});

test("offline draft: edits and one send survive the gap and arrive once", async ({ browser }) => {
  const helper = await signIn(browser, "Helper · Amit");
  await helper.getByRole("button", { name: "Type", exact: true }).click();
  await helper.getByLabel(/Items, a change/).fill("ek Diet Coke");
  await helper.getByRole("button", { name: "Apply" }).click();
  await expect(helper.getByRole("group", { name: /Diet Coke/ })).toBeVisible();
  await helper.context().setOffline(true);
  await expect(helper.getByText(/You're offline/)).toBeVisible();
  await expect(helper.getByRole("button", { name: "Speak", exact: true })).toBeDisabled();
  await helper.getByRole("button", { name: /Increase Diet Coke/ }).click();
  await expect(helper.getByText("Saved on this phone", { exact: true })).toBeVisible();
  await helper.getByRole("button", { name: "Send to owner" }).click();
  await expect(helper.getByText("Waiting to sync")).toBeVisible();
  await expect(helper.getByText("Sent to owner", { exact: true })).toHaveCount(0); // never claimed early
  await helper.context().setOffline(false);
  await expect(helper.getByText("Sent to owner", { exact: true })).toBeVisible();
  await expect(helper.getByText(/1 items? · ₹100/)).toBeVisible();
});

test("helper cannot open owner screens", async ({ browser }) => {
  const helper = await signIn(browser, "Helper · Amit");
  await helper.goto("/owner/bills");
  await expect(helper).toHaveURL(/\/helper$/);
});
