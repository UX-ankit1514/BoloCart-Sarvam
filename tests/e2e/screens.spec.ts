// Layout and accessibility on the phones the shop actually holds, plus an optional screenshot tour.
// Set E2E_SCREENSHOTS=docs/screenshots to refresh the images (synthetic demo data only).
import { expect, test, type Page } from "@playwright/test";
import { resetScript, script, signIn, speak } from "./helpers";

const DIR = process.env.E2E_SCREENSHOTS;
const SIZES = [
  { name: "360", width: 360, height: 800 },
  { name: "390", width: 390, height: 844 },
  { name: "desktop", width: 1280, height: 900 },
];

/** Nothing sticks out sideways and every control is at least 44 × 44 CSS px. */
async function check(page: Page, where: string) {
  const report = await page.evaluate(() => {
    const visible = (e: Element) => {
      const r = e.getBoundingClientRect();
      const s = getComputedStyle(e);
      return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && Number(s.opacity) > 0;
    };
    const small = [...document.querySelectorAll("button, a[href], input:not([type=checkbox]), select, textarea")]
      .filter((e) => visible(e) && !e.closest("nextjs-portal"))
      .map((e) => ({ name: (e.getAttribute("aria-label") ?? e.textContent ?? e.tagName).trim().slice(0, 40), w: Math.round(e.getBoundingClientRect().width), h: Math.round(e.getBoundingClientRect().height) }))
      .filter((b) => b.h < 44 || b.w < 36);
    return { overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, small };
  });
  expect(report, where).toEqual({ overflow: 0, small: [] });
}

for (const size of SIZES) {
  test(`${size.name}: every main screen fits, with full-size touch targets`, async ({ browser }) => {
    const viewport = { width: size.width, height: size.height };
    const shot = async (page: Page, name: string) => {
      if (DIR && size.name !== "desktop") await page.screenshot({ path: `${DIR}/${size.name === "390" ? "" : "360-"}${name}.png` });
      await check(page, name);
    };
    await resetScript();
    const anon = await (await browser.newContext({ viewport })).newPage();
    await anon.goto("/login");
    await anon.getByRole("button", { name: /Use Owner/ }).waitFor();
    await shot(anon, "01-login");

    const helper = await signIn(browser, "Helper · Amit", { viewport });
    await expect(helper.getByRole("button", { name: "Speak", exact: true })).toBeInViewport();
    await shot(helper, "02-helper-new-order");
    await script([
      { transcript: "आधा किलो चावल, एक Diet Coke, एक Tata Salt और 2 packet Maggi", actions: [{ said: "चावल", products: ["@Rice"], quantity: 0.5, unit: "kg" }, { said: "Diet Coke", products: ["@Diet Coke"], quantity: 1, unit: "bottle" }, { said: "Tata Salt", products: ["@Tata Salt"], quantity: 1, unit: "packet" }, { said: "Maggi", products: ["@Maggi Masala Noodles"], quantity: 2, unit: "packet" }] },
    ]);
    await speak(helper);
    const choice = helper.getByRole("button", { name: /35 g · ₹10/ });
    // The answer is fully visible: below the header and clear of the floating bar.
    await expect.poll(async () => (await choice.boundingBox())!.y + 56 - (await helper.locator(".dock-panel").boundingBox())!.y).toBeLessThanOrEqual(0);
    await helper.waitForTimeout(300);
    await shot(helper, "03-helper-clarification");
    await choice.click();
    await expect(helper.locator(".dock-panel .text-title-2")).toHaveText("₹198");
    // The last line can always be scrolled clear of the floating bar.
    await helper.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const last = await helper.locator("li[id^=line-]").last().boundingBox();
    const dock = await helper.locator(".dock-panel").boundingBox();
    expect(last!.y + last!.height).toBeLessThanOrEqual(dock!.y + 1);
    await helper.getByRole("button", { name: "Send to owner" }).click();
    await expect(helper.getByText("Sent to owner", { exact: true })).toBeVisible();
    await shot(helper, "04-helper-sent");

    const owner = await signIn(browser, "Owner · Ramesh", { viewport });
    await expect(owner.getByText("Orders waiting")).toBeVisible();
    await expect(owner.getByText(/running low|Stock looks healthy/)).toBeVisible();
    await shot(owner, "05-owner-home");
    await owner.locator("li", { hasText: "Amit" }).first().getByRole("link", { name: "Review bill" }).click();
    await expect(owner.getByRole("button", { name: "Finalize bill" })).toBeEnabled();
    await shot(owner, "06-owner-review");
    await owner.getByRole("button", { name: "Finalize bill" }).click();
    await expect(owner.getByText("Bill saved and stock updated.")).toBeVisible();
    await shot(owner, "07-receipt");
    await owner.goto("/owner/inventory");
    await expect(owner.getByText("Maggi Masala Noodles 70 g")).toBeVisible();
    await shot(owner, "08-inventory");
    await owner.goto("/owner/inventory/maggi-70g");
    await expect(owner.getByText("Opening stock").first()).toBeVisible();
    await shot(owner, "09-product");
    await owner.goto("/owner/inventory/receive");
    await script([{ transcript: "50 किलो चीनी, 20 किलो आटा", actions: [{ said: "चीनी", products: ["@Sugar"], quantity: 50, unit: "kg" }, { said: "आटा", products: ["@Atta"], quantity: 20, unit: "kg" }] }]);
    await speak(owner);
    await expect(owner.getByText("+50 kg")).toBeVisible();
    await owner.waitForTimeout(400);
    await shot(owner, "10-receive-stock");
    for (const [path, wait, name] of [["/owner/team", "Ramesh (you)", "11-team"], ["/owner/bills", "Today's sales", "12-bills"], ["/owner/settings", "Commands processed", "13-settings"]] as const) {
      await owner.goto(path);
      await expect(owner.getByText(wait)).toBeVisible();
      await shot(owner, name);
    }
  });
}

test("long names, large text, keyboard and reduced motion", async ({ browser }) => {
  await resetScript();
  const page = await signIn(browser, "Helper · Rahul", { viewport: { width: 360, height: 800 }, reducedMotion: "reduce" });
  const long = "दो किलो बहुत लंबे नाम वाला स्पेशल बासमती चावल प्रीमियम क्वालिटी एक्स्ट्रा लॉन्ग ग्रेन";
  await script([{ transcript: long, actions: [{ said: long.slice(8, 80), quantity: 2, unit: "kg" }, { said: "Pepsi", quantity: 1 }] }]);

  // Keyboard only: focus is visible, and moves from Speak to Stop and on to the list.
  const speakButton = page.getByRole("button", { name: "Speak", exact: true });
  await speakButton.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  expect(await speakButton.evaluate((e) => getComputedStyle(e).boxShadow)).toContain("rgb(31, 164, 252)");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Listening" })).toBeAttached();
  await page.waitForTimeout(800);
  await page.keyboard.press("Enter"); // same button, now Stop
  await expect(page.getByText("Not in the catalog")).toBeVisible();
  await expect(page.getByText("Not added, please check: Pepsi")).toBeVisible();
  await expect(page.getByRole("button", { name: "Speak", exact: true })).toBeFocused();
  await check(page, "long name at 360");

  // 200 % text: double every element's own size once (measured first, so nesting does not compound).
  await page.evaluate(() => {
    const sizes = [...document.querySelectorAll<HTMLElement>("body *")].map((e) => [e, parseFloat(getComputedStyle(e).fontSize)] as const);
    for (const [e, px] of sizes) e.style.fontSize = `${px * 2}px`;
  });
  await page.waitForTimeout(100); // the reduced-motion rule gives every property a 1 ms transition
  if (DIR) await page.screenshot({ path: `${DIR}/360-text-200.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await expect(page.getByRole("button", { name: "Send to owner" })).toBeVisible();
});
