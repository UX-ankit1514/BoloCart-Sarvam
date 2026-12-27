// The owner's queue search in a rush: two helpers, look-alike numbers and a queue that keeps moving.
// Orders are typed on the helpers' phones. The local emulator is only edited to empty the queue,
// to jump the order counter and to fill the layout test.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { check, doubleText, signIn } from "./helpers";

process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
const SHOTS = process.env.E2E_SCREENSHOTS;
const store = () => getFirestore(getApps()[0] ?? initializeApp({ projectId: "demo-bolocart" })).doc("stores/demo-store");
const waiting = () => store().collection("orders").where("status", "==", "PENDING_REVIEW");

async function emptyQueue() {
  const batch = store().firestore.batch();
  for (const d of (await waiting().get()).docs) batch.update(d.ref, { status: "CANCELLED" });
  await batch.commit();
}

const label = (n: number) => `#${String(n).padStart(4, "0")}`;

/** Types one order on a helper's phone, sends it and returns its number. */
async function sendOrder(helper: Page, text: string): Promise<number> {
  const next = helper.getByRole("button", { name: "Start next order" });
  if (await next.isVisible()) await next.click();
  const type = helper.getByLabel(/Items, a change, or an answer/);
  if (!(await type.isVisible())) await helper.getByRole("button", { name: "Type", exact: true }).click();
  await type.fill(text);
  await helper.getByRole("button", { name: "Apply" }).click();
  await helper.getByRole("button", { name: "Send to owner" }).click();
  await expect(helper.getByText("Sent to owner", { exact: true })).toBeVisible();
  return Number((await helper.getByText(/^Order #\d{4,}/).first().textContent())!.match(/#(\d+)/)![1]);
}

const box = (page: Page) => page.getByRole("searchbox", { name: "Search pending orders by helper name or order number" });
const cards = (page: Page): Locator => page.locator("li", { has: page.getByRole("link", { name: "Review bill" }) });
/** The order numbers on screen, top to bottom. */
const expectQueue = (page: Page, numbers: number[]) =>
  expect.poll(async () => (await cards(page).allTextContents()).map((t) => Number(t.match(/Order #(\d+)/)![1])), { message: `queue shows ${numbers}` }).toEqual(numbers);

test.beforeEach(emptyQueue);
test.afterAll(emptyQueue);

test("two helpers, look-alike numbers, new arrivals and a bill finalized during a search", async ({ browser }) => {
  const owner = await signIn(browser, "Owner · Ramesh");
  const rahul = await signIn(browser, "Helper · Rahul");
  const amit = await signIn(browser, "Helper · Amit");

  // Quiet counter: nothing new on the screen.
  await expect(owner.getByText("Nothing waiting.")).toBeVisible();
  await expect(owner.getByRole("link", { name: "New voice bill" })).toBeVisible();
  await expect(box(owner)).toHaveCount(0);

  const first = await sendOrder(rahul, "ek Diet Coke");
  await expectQueue(owner, [first]);
  await expect(box(owner)).toHaveCount(0); // one order needs no search

  await store().update({ nextOrderNumber: first + 100 });
  const lookAlike = await sendOrder(amit, "aadha kilo chawal");
  const third = await sendOrder(rahul, "ek Tata Salt");
  expect(lookAlike).toBe(first + 100); // for example #0041 and #0141
  await expectQueue(owner, [first, lookAlike, third]);
  await expect(owner.getByText("3 pending orders, oldest first")).toBeVisible();

  // Searching reads nothing new: no app request and no new Firestore listener.
  const reads: string[] = [];
  owner.on("request", (r) => {
    if (r.url().includes("/api/") || r.postData()?.includes("addTarget")) reads.push(r.url());
  });
  for (const text of [`${first}`, label(first).slice(1), label(first)]) {
    await box(owner).fill(text);
    await expectQueue(owner, [first]);
    await expect(owner.getByText("Showing 1 of 3 pending orders")).toBeVisible();
  }
  await box(owner).fill("RAH");
  await expectQueue(owner, [first, third]);
  await expect(owner.getByText("Showing 2 of 3 pending orders")).toBeVisible();
  await expect(owner.getByText("3 pending", { exact: true })).toBeVisible(); // the total stays
  expect(reads).toEqual([]);

  // A hidden arrival is still announced and counted. A matching one joins at the end.
  const hidden = await sendOrder(amit, "ek Diet Coke");
  await expect(owner.getByText(`New order ${label(hidden)} from Amit`)).toBeVisible();
  await expect(owner.getByText("Showing 2 of 4 pending orders")).toBeVisible();
  await expectQueue(owner, [first, third]);
  const joined = await sendOrder(rahul, "ek Diet Coke");
  await expect(owner.getByText(`New order ${label(joined)} from Rahul`)).toBeVisible();
  await expect(owner.getByText("Showing 3 of 5 pending orders")).toBeVisible();
  await expectQueue(owner, [first, third, joined]);

  // No match is not an empty queue, and one tap brings everything back.
  await box(owner).fill("Suresh");
  await expect(owner.getByText("No pending order from “Suresh”")).toBeVisible();
  await expect(owner.getByText("Nothing waiting")).toHaveCount(0);
  await owner.getByRole("button", { name: "Show all 5 pending orders" }).click();
  await expectQueue(owner, [first, lookAlike, third, hidden, joined]);
  await expect(box(owner)).toHaveValue("");

  // The same order is billed on a second owner phone while this one is searching for it.
  await box(owner).fill(String(first));
  await expectQueue(owner, [first]);
  const second = await signIn(browser, "Owner · Ramesh");
  await cards(second).filter({ hasText: `Order ${label(first)}` }).getByRole("link", { name: "Review bill" }).click();
  await second.getByRole("button", { name: "Finalize bill" }).click();
  await expect(second.getByText("Bill saved and stock updated.")).toBeVisible();
  await expect(owner.getByText(`Order ${label(first)} is not pending`)).toBeVisible();
  await expectQueue(owner, []); // #0141 is never offered in its place
  await expect(owner.getByText("Showing 0 of 4 pending orders")).toBeVisible();
  await owner.getByRole("button", { name: "Clear search" }).click();
  await expectQueue(owner, [lookAlike, third, hidden, joined]);

  // The search opens the right bill, and an emptied queue forgets the search.
  await box(owner).fill("amit");
  await expectQueue(owner, [lookAlike, hidden]);
  await emptyQueue();
  await expect(owner.getByText("Nothing waiting.")).toBeVisible();
  await expect(box(owner)).toHaveCount(0);
  const after = await sendOrder(rahul, "ek Diet Coke");
  await expectQueue(owner, [after]);
});

test("Orders → Pending has the same search and also announces arrivals", async ({ browser }) => {
  const rahul = await signIn(browser, "Helper · Rahul");
  const amit = await signIn(browser, "Helper · Amit");
  const owner = await signIn(browser, "Owner · Ramesh");
  await owner.goto("/owner/orders");
  await expect(owner.getByText("Nothing waiting", { exact: true })).toBeVisible();

  const first = await sendOrder(rahul, "ek Diet Coke");
  const second = await sendOrder(amit, "ek Tata Salt");
  await expect(owner.getByText(`New order ${label(second)} from Amit`)).toBeVisible();
  await expectQueue(owner, [first, second]);
  await box(owner).fill("ami");
  await expectQueue(owner, [second]);
  const third = await sendOrder(rahul, "ek Tata Salt");
  await expect(owner.getByText(`New order ${label(third)} from Rahul`)).toBeVisible();
  await expect(owner.getByText("Showing 1 of 3 pending orders")).toBeVisible();

  // The Search key closes the phone keyboard and keeps the result.
  await box(owner).press("Enter");
  await expect(box(owner)).not.toBeFocused();
  await expect(box(owner)).toHaveValue("ami");
  await expectQueue(owner, [second]);

  // With a keyboard, clearing puts the focus back in the field.
  await box(owner).focus();
  await owner.keyboard.press("Tab");
  await expect(owner.getByRole("button", { name: "Clear search" })).toBeFocused();
  await owner.keyboard.press("Enter");
  await expect(box(owner)).toBeFocused();
  await expectQueue(owner, [first, second, third]);

  // The other tabs are not part of the search. Coming back starts clean.
  await box(owner).fill("ami");
  for (const tab of ["Returned", "Recent"]) {
    await owner.getByRole("radio", { name: tab }).click();
    await expect(box(owner)).toHaveCount(0);
  }
  await owner.getByRole("radio", { name: "Pending" }).click();
  await expectQueue(owner, [first, second, third]);
  await expect(owner.getByText(/^New order/)).toHaveCount(0); // switching tabs announces nothing old

  // From search to the right bill.
  await box(owner).fill(label(second));
  await cards(owner).getByRole("link", { name: "Review bill" }).click();
  await expect(owner.getByText(`Order ${label(second)}`).first()).toBeVisible();
  await expect(owner.getByText(/Amit/).first()).toBeVisible();
});

test("helpers never see the owner's queue or its search", async ({ browser }) => {
  const helper = await signIn(browser, "Helper · Amit");
  await sendOrder(helper, "ek Diet Coke");
  await sendOrder(helper, "ek Tata Salt");
  for (const path of ["/owner", "/owner/orders"]) {
    await helper.goto(path);
    await expect(helper).toHaveURL(/\/helper$/);
    await expect(helper.getByRole("searchbox")).toHaveCount(0);
  }
  await helper.goto("/helper/orders");
  await expect(helper.locator("li", { hasText: "Order #" }).first()).toBeVisible();
  await expect(helper.getByRole("searchbox")).toHaveCount(0);
});

for (const width of [320, 360, 390, 1280]) {
  test(`${width} px: the search, a match and no match fit, also with large text`, async ({ browser }) => {
    const helper = await signIn(browser, "Helper · Rahul");
    await sendOrder(helper, "aadha kilo chawal aur ek Diet Coke");
    const [model] = (await waiting().get()).docs;
    const names = ["Amit", "Rahul", "Venkatasubramanian Lakshminarayanan", "Amit"];
    for (const [i, createdByName] of names.entries()) {
      const id = `layout-${width}-${i}`;
      await store().collection("orders").doc(id).set({ ...model.data(), orderId: id, orderNumber: model.get("orderNumber") + 1 + i, createdByName, submittedAt: new Date() });
    }

    const owner = await signIn(browser, "Owner · Ramesh", { viewport: { width, height: width === 1280 ? 900 : 800 } });
    const shot = async (name: string) => {
      if (SHOTS) await owner.screenshot({ path: `${SHOTS}/queue-${width}-${name}.png` });
    };
    for (const path of ["/owner", "/owner/orders"]) {
      const where = path === "/owner" ? "home" : "orders";
      await owner.goto(path);
      await expect(owner.getByText("5 pending orders, oldest first")).toBeVisible();
      await expect(cards(owner).first()).toBeInViewport({ ratio: width === 320 ? 0.5 : 1 }); // the queue still comes first
      await shot(`${where}-all`);
      await check(owner, `${where}, all`);
      await box(owner).fill("amit");
      await expect(owner.getByText("Showing 2 of 5 pending orders")).toBeVisible();
      const field = (await box(owner).boundingBox())!;
      const clear = (await owner.getByRole("button", { name: "Clear search" }).boundingBox())!;
      expect(clear.y >= field.y && clear.y + clear.height <= field.y + field.height && clear.x + clear.width <= field.x + field.width, "the clear button sits inside the field").toBe(true);
      await shot(`${where}-amit`);
      await check(owner, `${where}, match`);
      await box(owner).fill("Venkatasubramanian Lakshminarayanan Iyer of the evening shift");
      await expect(owner.getByText(/^No pending order from/)).toBeVisible();
      await shot(`${where}-none`);
      await check(owner, `${where}, no match`);
      await doubleText(owner);
      await owner.waitForTimeout(200);
      await shot(`${where}-none-200`);
      expect(await owner.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }
  });
}
