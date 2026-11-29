// PRD §32.5 multi-device scenario with two independent authenticated browser sessions.
// Voice is driven through the clearly labeled typed-command input (headless browsers have
// no microphone); it uses the same parser → validation → pricing pipeline as speech.
import { expect, test, type Browser, type Page } from "@playwright/test";

const SHOTS = process.env.E2E_SCREENSHOTS;

async function signIn(browser: Browser, label: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByRole("button", { name: new RegExp(`Use ${label}`) }).click();
  return page;
}

async function stockOf(page: Page, productId: string): Promise<string> {
  await page.goto(`/owner/inventory/${productId}`);
  const value = page.getByText("In stock").locator("xpath=following-sibling::p[1]");
  await expect(value).toBeVisible();
  return (await value.textContent())!.trim();
}

const toBase = (label: string) => {
  const [n, unit] = label.split(" ");
  const v = Number(n);
  return unit === "kg" || unit === "L" ? Math.round(v * 1000) : Math.round(v);
};

test("helper voice order → live owner queue → owner edit → finalize → stock deducted", async ({ browser }) => {
  const owner = await signIn(browser, "Owner · Ramesh");
  await expect(owner).toHaveURL(/\/owner$/);
  const riceBefore = toBase(await stockOf(owner, "rice-loose"));
  const cokeBefore = toBase(await stockOf(owner, "diet-coke-500ml"));
  await owner.goto("/owner");
  await expect(owner.getByRole("heading", { name: "Incoming orders" })).toBeVisible();

  const helper = await signIn(browser, "Helper · Rahul");
  await expect(helper).toHaveURL(/\/helper$/);
  await expect(helper.getByText("Demo voice: browser speech recognition + rule-based parser (no AI)")).toBeVisible();
  await helper.getByRole("button", { name: "Type a command instead" }).click();
  await helper.getByLabel(/Type or dictate a command/).fill("aadha kilo chawal aur ek Diet Coke");
  await helper.getByRole("button", { name: "Apply" }).click();
  await expect(helper.getByText("Rice", { exact: true })).toBeVisible();
  await expect(helper.getByText("Diet Coke · 500 ml")).toBeVisible();
  if (SHOTS) await helper.screenshot({ path: `${SHOTS}/helper-draft.png`, fullPage: true });

  await helper.getByRole("button", { name: "Send to owner" }).click();
  await expect(helper.getByText("Sent to owner", { exact: true })).toBeVisible();
  const sentAt = Date.now();
  const orderLabel = (await helper.getByText(/^Order #\d{4}/).first().textContent())!.match(/#\d{4}/)![0];

  // Owner receives it without refreshing (Firestore real-time listener).
  const card = owner.locator("li", { hasText: `Order ${orderLabel}` });
  await expect(card).toBeVisible();
  const syncMs = Date.now() - sentAt;
  console.log(`owner saw ${orderLabel} ${syncMs} ms after the helper's acknowledged send`);
  if (SHOTS) await owner.screenshot({ path: `${SHOTS}/owner-home.png`, fullPage: true });
  await card.getByRole("link", { name: "Review bill" }).click();

  // Owner edits an item: 1 → 2 Diet Coke.
  await owner.getByRole("button", { name: /Increase Diet Coke/ }).click();
  await expect(owner.locator(".text-price", { hasText: /^₹200$/ })).toBeVisible();
  if (SHOTS) await owner.screenshot({ path: `${SHOTS}/owner-review.png`, fullPage: true });
  await owner.getByRole("button", { name: "Confirm & generate bill" }).click();
  await expect(owner.getByText("Bill saved and stock updated.")).toBeVisible();
  await expect(owner.getByRole("article").locator(".text-price", { hasText: /^₹200$/ })).toBeVisible();
  if (SHOTS) await owner.screenshot({ path: `${SHOTS}/owner-receipt.png`, fullPage: true });

  // WhatsApp share opens click-to-chat with the formatted receipt. window.open is
  // captured, so nothing leaves the browser.
  await owner.evaluate(() => {
    const w = window as Window & { openedUrls?: string[] };
    w.openedUrls = [];
    w.open = (url?: string | URL) => {
      w.openedUrls!.push(String(url));
      return null;
    };
  });
  await owner.getByRole("button", { name: "WhatsApp" }).click();
  await owner.getByRole("button", { name: "Choose contact in WhatsApp" }).click();
  const opened = await owner.evaluate(() => (window as Window & { openedUrls?: string[] }).openedUrls ?? []);
  expect(opened).toHaveLength(1);
  const waUrl = new URL(opened[0]);
  expect(`${waUrl.origin}${waUrl.pathname}`).toBe("https://wa.me/");
  const waText = waUrl.searchParams.get("text") ?? "";
  expect(waText).toMatch(/^🧾 \*Sharma Kirana Store\*\n/);
  expect(waText).toContain("500 g × ₹200.00/kg = *₹100.00*");
  expect(waText).toContain("*Grand Total: ₹200.00*");

  // Helper sees the updated status live.
  await helper.goto("/helper/orders");
  await expect(helper.locator("li", { hasText: `Order ${orderLabel}` }).getByText("Finalized")).toBeVisible();

  // Inventory reflects the final quantities exactly.
  expect(toBase(await stockOf(owner, "rice-loose"))).toBe(riceBefore - 500);
  expect(toBase(await stockOf(owner, "diet-coke-500ml"))).toBe(cokeBefore - 2);
});

test("helper cannot open owner screens", async ({ browser }) => {
  const helper = await signIn(browser, "Helper · Amit");
  await expect(helper).toHaveURL(/\/helper$/);
  await helper.goto("/owner/bills");
  await expect(helper).toHaveURL(/\/helper$/);
});
