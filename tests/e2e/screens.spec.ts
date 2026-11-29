// Visual tour of the main screens (also a smoke test for each page).
// Screenshots are written only when E2E_SCREENSHOTS is set, e.g. docs/screenshots.
import { expect, test, type Browser, type Page } from "@playwright/test";

const DIR = process.env.E2E_SCREENSHOTS;
const shot = async (page: Page, name: string) => {
  if (DIR) await page.screenshot({ path: `${DIR}/${name}.png` });
};

async function signIn(browser: Browser, label: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/login");
  await page.getByRole("button", { name: new RegExp(`Use ${label}`) }).click();
  return page;
}

test("screen tour", async ({ browser }) => {
  const anon = await (await browser.newContext()).newPage();
  await anon.goto("/login");
  await expect(anon.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await shot(anon, "01-login");

  const helper = await signIn(browser, "Helper · Amit");
  await expect(helper.getByRole("heading", { name: "New order" })).toBeVisible();
  await shot(helper, "02-helper-new-order");
  await helper.getByRole("button", { name: "Type a command instead" }).click();
  await helper.getByLabel(/Type or dictate a command/).fill("Aadha kilo dal, sau rupaye kilo, ek Diet Coke aur do packet Maggi");
  await helper.getByRole("button", { name: "Apply" }).click();
  await expect(helper.getByText("Which one?")).toBeVisible();
  await helper.getByText("Which one?").scrollIntoViewIfNeeded();
  await shot(helper, "03-helper-clarification");
  await helper.getByRole("button", { name: /Maggi Masala Noodles 70 g/ }).click();
  await expect(helper.getByText("Which one?")).toHaveCount(0);
  await helper.getByRole("button", { name: "Send to owner" }).click();
  await expect(helper.getByText("Sent to owner", { exact: true })).toBeVisible();
  await shot(helper, "04-helper-sent");

  const owner = await signIn(browser, "Owner · Ramesh");
  await expect(owner.getByRole("heading", { name: "Incoming orders" })).toBeVisible();
  await expect(owner.locator("li", { hasText: "From Amit" }).first()).toBeVisible();
  await expect(owner.getByText(/running low|Stock looks healthy/)).toBeVisible();
  await shot(owner, "05-owner-home");
  await owner.locator("li", { hasText: "From Amit" }).first().getByRole("link", { name: "Review bill" }).click();
  await expect(owner.getByRole("button", { name: "Confirm & generate bill" })).toBeEnabled();
  await shot(owner, "06-owner-review");
  await owner.getByRole("button", { name: "Confirm & generate bill" }).click();
  await expect(owner.getByText("Bill saved and stock updated.")).toBeVisible();
  await shot(owner, "07-receipt");

  await owner.goto("/owner/inventory");
  await expect(owner.getByText("Maggi Masala Noodles 70 g")).toBeVisible();
  await shot(owner, "08-inventory");
  await owner.goto("/owner/inventory/maggi-70g");
  await expect(owner.getByText("Opening stock").first()).toBeVisible();
  await shot(owner, "09-product");
  await owner.goto("/owner/inventory/receive");
  await owner.getByRole("button", { name: "Type a command instead" }).click();
  await owner.getByLabel(/Type or dictate a command/).fill("Aaj 50 kilo cheeni, 20 kilo aata aur 30 packet Kurkure aaye hain");
  await owner.getByRole("button", { name: "Apply" }).click();
  await expect(owner.getByText("+50 kg")).toBeVisible();
  await shot(owner, "10-receive-stock");
  await owner.goto("/owner/team");
  await expect(owner.getByText("Ramesh (you)")).toBeVisible();
  await expect(owner.getByRole("button", { name: /Copy code|Invite helper/ })).toBeVisible();
  await shot(owner, "11-team");
  await owner.goto("/owner/bills");
  await expect(owner.getByText(/BC-\d{6}/).first()).toBeVisible();
  await shot(owner, "12-bills");
  await owner.goto("/owner/settings");
  await expect(owner.getByText("Commands processed")).toBeVisible();
  await shot(owner, "13-settings");
});
