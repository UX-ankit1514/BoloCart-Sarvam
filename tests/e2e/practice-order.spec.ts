// The practice order of the no-key demo. Most of these need an app started WITHOUT a voice key, next to
// the scripted-voice app the other browser tests use:
//   npm run demo -- --port 3101 --prod        then E2E_NO_KEY_URL=http://localhost:3101
import { expect, test, type Page } from "@playwright/test";
import { check, doubleText, signIn } from "./helpers";

const NO_KEY = process.env.E2E_NO_KEY_URL;
const FIRESTORE = process.env.E2E_FIRESTORE_URL ?? "http://127.0.0.1:8080";

declare global {
  interface Window {
    micRequests: number;
  }
}

const entry = (page: Page) => page.getByRole("link", { name: "Try a practice order" });
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const start = (page: Page) => button(page, "“aadha kilo chawal aur do packet Maggi”");
const correct = (page: Page) => button(page, "“Maggi ek kar do”");
const rows = (page: Page) => page.getByRole("list", { name: "Practice items" }).getByRole("listitem");
const total = (page: Page) => page.locator(".dock-panel .text-title-2");

/** Every document in the emulator, with its write time: any write at all shows up here. */
async function database() {
  const collections = ["orders", "invoices", "stockMovements", "stockReceipts", "products", "stores", "usage", "idempotency", "auditLogs", "members", "users", "voiceSessions", "settings", "invitations"];
  const found = await Promise.all(collections.map(async (collectionId) => {
    const res = await fetch(`${FIRESTORE}/v1/projects/demo-bolocart/databases/(default)/documents:runQuery`, {
      method: "POST",
      headers: { authorization: "Bearer owner" },
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId, allDescendants: true }] } }),
    });
    const docs = ((await res.json()) as { document?: { name: string; updateTime: string } }[]).flatMap((r) => (r.document ? [`${r.document.name} ${r.document.updateTime}`] : []));
    return docs.sort();
  }));
  expect(found[4].length).toBeGreaterThan(20); // the products are there, so the query itself works
  return found.flat();
}

/** What this phone keeps for itself: drafts, the send queue and the draft pointer. */
const phone = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const open = indexedDB.open("bolocart");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const store = open.result.transaction("kv").objectStore("kv");
          const keys = store.getAllKeys();
          const values = store.getAll();
          values.onsuccess = () => resolve(Object.fromEntries(keys.result.map((k, i) => [String(k), values.result[i]]).filter(([k]) => !String(k).endsWith("catalog"))));
        };
      }),
  );

/** Signs in on the no-key app and counts every way to reach a microphone. */
async function noKey(browser: Parameters<typeof signIn>[0], who = "Helper · Rahul", viewport = { width: 390, height: 844 }) {
  const page = await signIn(browser, who, { baseURL: NO_KEY, viewport });
  await page.addInitScript(() => {
    window.micRequests = 0;
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => (window.micRequests++, open(c));
    const w = window as unknown as Record<string, unknown>;
    for (const name of ["SpeechRecognition", "webkitSpeechRecognition"]) w[name] = class { constructor() { window.micRequests++; } };
  });
  return page;
}

test("scripted or Sarvam voice: not offered, and the address does not exist", async ({ browser }) => {
  for (const [who, order, practice] of [["Helper · Rahul", "/helper", "/helper/practice"], ["Owner · Ramesh", "/owner/orders/new", "/owner/orders/practice"]]) {
    const page = await signIn(browser, who);
    await page.goto(order);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByLabel("Main")).toBeVisible();
    await expect(entry(page)).toHaveCount(0);
    await page.goto(practice);
    await expect(page.getByText("This page could not be found.")).toBeVisible();
    await expect(page.getByText(/practice/i)).toHaveCount(0);
  }
});

test.describe("no-key demo", () => {
  test.skip(!NO_KEY, "Set E2E_NO_KEY_URL to an app started with `npm run demo` (no voice key)");

  test("a waiting draft survives practice, and practice leaves no trace", async ({ browser }) => {
    const page = await noKey(browser);
    await page.reload();
    await button(page, "Type").click();
    await page.getByLabel(/Items, a change/).fill("ek Diet Coke");
    await button(page, "Apply").click();
    await expect(total(page)).toHaveText("₹50");
    const heading = await page.locator("#draft-heading").textContent();
    expect(heading).toMatch(/^Order #\d{4}$/);
    await page.waitForTimeout(1_500); // the usage counter is written after the reply
    const before = { database: await database(), phone: await phone(page) };
    const draftIsBack = async () => {
      await expect(page.locator("#draft-heading")).toHaveText(heading!);
      await expect(total(page)).toHaveText("₹50");
      await expect(page.getByRole("list", { name: "Order items" }).getByRole("listitem")).toHaveCount(1);
    };

    const sent: string[] = [];
    page.on("request", (r) => {
      const url = new URL(r.url());
      if (!["localhost", "127.0.0.1"].includes(url.hostname) && !["data:", "blob:"].includes(url.protocol)) sent.push(`outside: ${url.host}`);
      else if (url.origin === new URL(NO_KEY!).origin && (r.method() !== "GET" || url.pathname.startsWith("/api/"))) sent.push(`${r.method()} ${url.pathname}`);
      else if (url.pathname.includes("/Write/") || url.pathname.includes(":commit")) sent.push(`direct write: ${url.pathname}`);
    });

    await entry(page).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Practice order");
    await expect(rows(page)).toHaveCount(0); // empty, whatever is waiting in the draft
    await start(page).click();
    await expect(rows(page)).toHaveCount(2);
    await expect(total(page)).toHaveText("₹100");
    await expect(button(page, /35 g · ₹10/)).toBeVisible();
    await button(page, /70 g · ₹20/).click();
    await expect(total(page)).toHaveText("₹140");
    const line = await rows(page).nth(1).getAttribute("id");

    await correct(page).click();
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).nth(1)).toHaveAttribute("id", line!);
    await expect(rows(page).nth(1)).toContainText("2 → 1");
    await expect(page.locator(".dock-panel")).toContainText(/₹140 →\s*, now\s*₹120/);
    await expect(total(page)).toHaveText("₹120");
    await button(page, "Undo").click();
    await expect(page.getByRole("group", { name: /Quantity of Maggi/ })).toContainText("2");
    await expect(total(page)).toHaveText("₹140");

    // The other pack, from a clean start.
    await button(page, "Restart").click();
    await expect(rows(page)).toHaveCount(0);
    await expect(start(page)).toBeFocused();
    await start(page).click();
    await button(page, /35 g · ₹10/).click();
    await expect(total(page)).toHaveText("₹120");
    await correct(page).click();
    await expect(total(page)).toHaveText("₹110");
    await button(page, "Undo").click();
    await expect(total(page)).toHaveText("₹120");

    // Nothing in practice can send, bill, price or speak.
    await expect(page.getByRole("button", { name: /send|bill|finalize|speak|^type$|price|receipt/i })).toHaveCount(0);
    expect(sent).toEqual([]);

    // Exit, then Back, then a reload in the middle, then a closed tab: the draft is always there.
    await button(page, "Exit").click();
    await draftIsBack();
    await entry(page).click();
    await start(page).click();
    await expect(rows(page)).toHaveCount(2);
    await page.reload();
    await expect(start(page)).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
    await start(page).click();
    await page.goBack();
    await draftIsBack();
    await page.goForward();
    await expect(start(page)).toBeVisible();
    await start(page).click();
    await page.getByRole("link", { name: "New order" }).click(); // leaving through the tab bar is an exit too
    await draftIsBack();
    expect(await page.evaluate(() => window.micRequests)).toBe(0);
    const again = await page.context().newPage();
    await page.goto("/helper/practice");
    await start(page).click();
    await page.close();
    await again.goto("/helper");
    await expect(again.locator("#draft-heading")).toHaveText(heading!);

    await again.waitForTimeout(1_500);
    expect(await phone(again)).toEqual(before.phone);
    expect(await database()).toEqual(before.database);
    expect(sent.filter((r) => r !== "GET /api/me" && r !== "GET /api/catalog")).toEqual([]);
  });

  test("offline in the middle: practice goes on and nothing waits to be sent", async ({ browser }) => {
    const page = await noKey(browser, "Helper · Amit");
    await page.waitForTimeout(500);
    const before = await database();
    await entry(page).click();
    await expect(start(page)).toBeVisible();
    await page.context().setOffline(true);
    await start(page).click();
    await button(page, /70 g · ₹20/).click();
    await correct(page).click();
    await expect(total(page)).toHaveText("₹120");
    await page.context().setOffline(false);
    await button(page, "Exit").click();
    await expect(button(page, "Speak")).toBeVisible(); // still an empty new order
    await page.waitForTimeout(1_500);
    expect(await phone(page)).toEqual({});
    expect(await database()).toEqual(before);
  });

  test("owner has the same practice, and each role keeps to its own pages", async ({ browser }) => {
    const owner = await noKey(browser, "Owner · Ramesh");
    const before = await database();
    await owner.goto("/owner/orders/new");
    await entry(owner).click();
    await start(owner).click();
    await button(owner, /70 g · ₹20/).click();
    await correct(owner).click();
    await expect(total(owner)).toHaveText("₹120");
    await button(owner, "Exit").click();
    await owner.waitForURL(/\/owner\/orders\/new$/);
    await expect(button(owner, "Speak")).toBeVisible();
    expect(await database()).toEqual(before);

    const helper = await noKey(browser);
    await helper.goto("/owner/orders/practice");
    await helper.waitForURL(/\/helper$/);
    const anonymous = await (await browser.newContext({ baseURL: NO_KEY })).newPage();
    await anonymous.goto("/helper/practice");
    await anonymous.waitForURL(/\/login$/);
  });

  test("keyboard only", async ({ browser }) => {
    const page = await noKey(browser);
    const tabTo = async (name: RegExp) => {
      for (let i = 0; i < 15; i++) {
        await page.keyboard.press("Tab");
        const at = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent ?? "");
        if (name.test(at)) return;
      }
      throw new Error(`Tab never reached ${name}`);
    };
    await entry(page).focus();
    await page.keyboard.press("Enter");
    await expect(start(page)).toBeVisible();
    await tabTo(/aadha kilo/);
    await page.keyboard.press("Enter");
    await expect(rows(page)).toHaveCount(2);
    await tabTo(/70 g/); // focus stayed next to the list, not at the top of the page
    await page.keyboard.press("Enter");
    await expect(total(page)).toHaveText("₹140");
    await tabTo(/Maggi ek kar do/);
    expect(await correct(page).evaluate((e) => getComputedStyle(e).boxShadow)).toContain("rgb(31, 164, 252)");
    await page.keyboard.press("Enter");
    await expect(total(page)).toHaveText("₹120");
    await tabTo(/^Undo$/);
    await page.keyboard.press("Enter");
    await expect(total(page)).toHaveText("₹140");
  });

  for (const width of [320, 360, 390]) {
    test(`${width}: fits with full-size touch targets, also with 200 % text`, async ({ browser }) => {
      const page = await noKey(browser, "Helper · Amit", { width, height: 740 });
      await check(page, "entry");
      await entry(page).click();
      await expect(start(page)).toBeInViewport({ ratio: 1 });
      await check(page, "start");
      await start(page).click();
      // The question can be answered without scrolling: clear of the practice bar and the floating total.
      const choice = button(page, /70 g · ₹20/);
      await expect.poll(async () => (await choice.boundingBox())!.y + 56 - (await page.locator(".dock-panel").boundingBox())!.y).toBeLessThanOrEqual(0);
      await check(page, "question");
      await choice.click();
      await check(page, "total");
      await correct(page).click();
      await expect(button(page, "Exit")).toBeInViewport({ ratio: 1 });
      await expect(button(page, "Undo")).toBeInViewport({ ratio: 1 });
      await check(page, "corrected");
      await doubleText(page);
      await page.waitForTimeout(200);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      await button(page, "Exit").click();
      await expect(entry(page)).toBeVisible();
    });
  }
});
