// The whole voice experience in real browsers: microphone capture (Chromium's fake device), WAV
// upload, routes, Firestore and UI. Sarvam's answers are scripted by tests/fixtures/sarvam-server.ts,
// so this proves BoloCart's behavior, not recognition quality. Needs an app started with --voice fixture.
import { expect, test, type Page } from "@playwright/test";
import { providerCalls, resetScript, script, signIn, speak, stockOf } from "./helpers";

const RICE = { said: "चावल", products: ["@Rice"], quantity: 0.5, unit: "kg" as const };
const MAGGI = { said: "Maggi", products: ["@Maggi Masala Noodles"], quantity: 2, unit: "packet" as const };
const LIST = { transcript: "आधा किलो loose चावल … और 2 packet Maggi", actions: [RICE, MAGGI] };
const PICK_20 = { transcript: "20 रुपये वाली", actions: [{ op: "choose" as const, said: "20 रुपये वाली", line: "L2", option: "B" }] };
const MAKE_ONE = { transcript: "sorry, make it one packet", language: "en-IN", actions: [{ op: "set_quantity" as const, said: "one packet", line: "L2", quantity: 1, unit: "packet" as const }] };
const total = (page: Page) => page.locator(".dock-panel .text-title-2");

test.beforeEach(resetScript);

test("₹140 → ₹120 across two languages, two phones, one bill", async ({ browser }) => {
  const owner = await signIn(browser, "Owner · Ramesh");
  const rice = await stockOf(owner, "rice-loose");
  const maggi = await stockOf(owner, "maggi-70g");
  await owner.goto("/owner");
  const helper = await signIn(browser, "Helper · Rahul");
  await script([LIST, PICK_20, MAKE_ONE]);

  await speak(helper);
  await expect(helper.getByText("Which one?")).toBeVisible();
  await expect(helper.getByRole("button", { name: /500 g of Rice/ })).toBeVisible(); // resolved line stays while asking
  await expect(helper.getByRole("button", { name: /35 g · ₹10/ })).toBeInViewport();
  await expect(helper.getByRole("button", { name: /70 g · ₹20/ })).toBeInViewport();
  await speak(helper);
  await expect(total(helper)).toHaveText("₹140");
  await speak(helper);
  await expect(total(helper)).toHaveText("₹120");
  await expect(helper.getByText("2 → 1")).toBeVisible();
  await expect(helper.locator("li[id^=line-]")).toHaveCount(2);

  // Undo and correct again by tap: still two lines.
  await helper.getByRole("button", { name: "Undo" }).click();
  await expect(total(helper)).toHaveText("₹140");
  await helper.getByRole("button", { name: /Decrease Maggi/ }).click();
  await expect(total(helper)).toHaveText("₹120");
  await expect(helper.locator("li[id^=line-]")).toHaveCount(2);

  await helper.getByRole("button", { name: "Send to owner" }).dblclick();
  await expect(helper.getByText("Sent to owner", { exact: true })).toBeVisible();
  const label = (await helper.getByText(/^Order #\d{4}/).first().textContent())!.match(/#\d{4}/)![0];
  await expect(owner.getByText("Orders waiting")).toBeVisible();
  await owner.locator("li", { hasText: `Order ${label}` }).getByRole("link", { name: "Review bill" }).click();
  await expect(owner.getByText("Stock will be low after this sale")).toBeVisible();
  await owner.getByRole("button", { name: "Finalize bill" }).dblclick();
  await expect(owner.getByText("Bill saved and stock updated.")).toBeVisible();
  expect(await stockOf(owner, "rice-loose")).toBe(rice - 500);
  expect(await stockOf(owner, "maggi-70g")).toBe(maggi - 1);
});

test("replies are spoken once, can be replayed or muted, and never repeat the edit", async ({ browser }) => {
  const page = await signIn(browser, "Helper · Amit");
  await script([LIST, PICK_20]);
  const tts = async () => (await providerCalls()).filter((c) => c.path === "/text-to-speech/stream").length;
  await speak(page);
  await expect.poll(tts).toBe(1);
  await page.getByRole("button", { name: "Play the reply again" }).click();
  await expect(page.getByRole("button", { name: "Play the reply again" })).toBeVisible();
  expect(await tts()).toBe(1); // replay uses the clip already on the phone
  await expect(total(page)).toHaveText("₹100");

  await page.getByRole("button", { name: /Voice language/ }).click();
  await page.getByRole("button", { name: "Sound on" }).click();
  await page.getByRole("button", { name: "Close" }).click();
  await speak(page);
  await expect(total(page)).toHaveText("₹140");
  expect(await tts()).toBe(1);
  await page.reload();
  await expect(total(page)).toHaveText("₹140"); // draft and choice survive a reload
  await page.getByRole("button", { name: /Voice language/ }).click();
  await expect(page.getByRole("button", { name: "Sound off" })).toBeVisible();
});

test("a dropped connection after the server worked never adds the list twice", async ({ browser }) => {
  const page = await signIn(browser, "Helper · Amit");
  await script([LIST]);
  await page.route("**/api/voice/turn", async (route) => {
    await route.fetch(); // the server did the work…
    await route.abort("connectionreset"); // …but the answer was lost
  });
  await speak(page);
  await expect(page.getByText("Which one?")).toBeVisible();
  await expect(page.locator("li[id^=line-]")).toHaveCount(2);
  expect((await providerCalls()).filter((c) => c.path === "/speech-to-text")).toHaveLength(1);
});

test("no answer at all, then Send again: still one list and one paid recognition", async ({ browser }) => {
  const page = await signIn(browser, "Helper · Amit");
  await script([LIST]);
  await page.route("**/api/voice/turn", async (route) => {
    await route.fetch();
    await route.abort("connectionreset");
  });
  await page.route("**/api/voice/turn/*", (route) => route.abort("connectionreset"));
  await speak(page);
  // The live list may already show the items; what matters is that repeating the turn changes nothing.
  const note = page.getByRole("alert").filter({ hasText: "can't add it twice" });
  await expect(note).toBeVisible();
  await page.unrouteAll();
  await note.getByRole("button", { name: "Send again" }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  await expect(page.locator("li[id^=line-]")).toHaveCount(2);
  await expect(total(page)).toHaveText("₹100");
  expect((await providerCalls()).filter((c) => c.path === "/speech-to-text")).toHaveLength(1);
});

test("losing the connection at Stop says so at once and keeps the recording", async ({ browser }) => {
  const page = await signIn(browser, "Helper · Amit");
  await script([LIST]);
  await page.getByRole("button", { name: "Speak", exact: true }).click();
  await page.getByRole("button", { name: "Stop", exact: true }).waitFor();
  await page.waitForTimeout(900);
  await page.context().setOffline(true);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  const note = page.getByRole("alert").filter({ hasText: "Your recording is kept" });
  await expect(note).toBeVisible();
  await page.context().setOffline(false);
  await note.getByRole("button", { name: "Send again" }).click();
  await expect(page.getByText("Which one?")).toBeVisible();
  await expect(page.locator("li[id^=line-]")).toHaveCount(2);
});

test("mic blocked, provider down, nothing understood: the way forward is next to the message", async ({ browser }) => {
  const page = await signIn(browser, "Helper · Amit");
  await page.evaluate(() => (navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError"))));
  await page.getByRole("button", { name: "Speak", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "microphone is blocked" })).toBeVisible();
  await page.reload();

  await script([{ transcript: "அரை கிலோ அரிசி", language: "ta-IN", llm: { status: 503 } }, LIST]);
  await speak(page);
  const problem = page.getByRole("alert").filter({ hasText: "busy" });
  await expect(problem).toContainText("அரை கிலோ அரிசி");
  await problem.getByRole("button", { name: "Send again" }).click(); // same recording, no need to repeat it
  await expect(page.getByText("Which one?")).toBeVisible();

  await script([{ transcript: "hmm haan", actions: [] }]);
  await speak(page);
  await page.getByRole("alert").filter({ hasText: "hmm haan" }).getByRole("button", { name: "Fix as text" }).click();
  await expect(page.getByLabel(/Items, a change/)).toHaveValue("hmm haan");
  await page.getByLabel(/Items, a change/).fill("70 gram wali");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(total(page)).toHaveText("₹140");
});

test("solo owner bills by voice; cancelling while it thinks adds nothing", async ({ browser }) => {
  const owner = await signIn(browser, "Owner · Ramesh");
  await owner.goto("/owner/orders/new");
  await script([{ ...LIST, llm: { delayMs: 1500 } }]);
  await speak(owner);
  await owner.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(owner.getByRole("button", { name: "Speak", exact: true })).toBeEnabled();
  await owner.waitForTimeout(1800);
  await expect(owner.locator("li[id^=line-]")).toHaveCount(0);

  await script([{ transcript: "एक किलो चावल", actions: [{ ...RICE, quantity: 1 }] }]);
  await speak(owner);
  await expect(total(owner)).toHaveText("₹200");
  await owner.getByRole("button", { name: "Review & bill" }).click();
  await owner.getByRole("button", { name: "Finalize bill" }).click();
  await expect(owner.getByText("Bill saved and stock updated.")).toBeVisible();
});

test("Cancel while the recording is still uploading adds nothing, now or after a reload", async ({ browser }) => {
  const page = await signIn(browser, "Helper · Amit");
  await script([LIST]);
  // A slow phone connection: the recording reaches the server a second after Cancel.
  let uploaded!: () => void;
  const upload = new Promise<void>((resolve) => (uploaded = resolve));
  await page.route("**/api/voice/turn", async (route) => {
    await new Promise((r) => setTimeout(r, 1_000));
    const response = await route.fetch().catch(() => null);
    uploaded();
    await (response ? route.fulfill({ response }) : route.abort()).catch(() => undefined);
  });
  await speak(page);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("button", { name: "Speak", exact: true })).toBeEnabled();
  await upload;
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByRole("button", { name: "Speak", exact: true })).toBeEnabled();
  await expect(page.locator("li[id^=line-]")).toHaveCount(0);
});

test("a delivery is added to stock only after the owner confirms", async ({ browser }) => {
  const owner = await signIn(browser, "Owner · Ramesh");
  const before = await stockOf(owner, "sugar-loose");
  await owner.goto("/owner/inventory/receive");
  await expect(owner.getByText("Adds to stock after you confirm. Not a sale.")).toBeVisible();
  await script([{ transcript: "50 किलो चीनी और 30 packet Kurkure", actions: [{ said: "चीनी", products: ["@Sugar"], quantity: 50, unit: "kg" }, { said: "Kurkure", products: ["@Kurkure Masala Munch"], quantity: 30, unit: "packet" }] }]);
  await speak(owner);
  await expect(owner.getByRole("button", { name: "Confirm stock" })).toBeDisabled();
  await owner.getByRole("button", { name: /Kurkure Masala Munch 40 g/ }).click();
  await expect(owner.getByText("+30")).toBeVisible();
  const other = await signIn(browser, "Owner · Ramesh");
  expect(await stockOf(other, "sugar-loose")).toBe(before);
  await owner.getByRole("button", { name: "Confirm stock" }).click();
  await expect(owner.getByText("Stock added to inventory")).toBeVisible();
  expect(await stockOf(other, "sugar-loose")).toBe(before + 50_000);
});
