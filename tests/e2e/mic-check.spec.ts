// The optional microphone check in the voice settings, in a real browser with the real recorder.
// Loudness is set by the test, so silence, faint and clear sound are the same on every machine.
// Needs the same running app as the other browser tests (--voice fixture).
import { chromium, expect, test, type Page } from "@playwright/test";
import { check, doubleText, providerCalls, resetScript, script, signIn, speak } from "./helpers";

declare global {
  interface Window {
    mic: { tracks: MediaStreamTrack[]; loudness: (rms: number) => void };
  }
}

const RICE = { transcript: "आधा किलो चावल", actions: [{ said: "चावल", products: ["@Rice"], quantity: 0.5, unit: "kg" as const }] };
const settings = (page: Page) => page.getByRole("dialog", { name: "Voice settings" });
const button = (page: Page, name: string) => settings(page).getByRole("button", { name, exact: true });
const result = (page: Page) => settings(page).getByRole("status");
const openSettings = (page: Page) => page.getByRole("button", { name: /Voice language/ }).click();
const liveTracks = (page: Page) => page.evaluate(() => window.mic.tracks.filter((t) => t.readyState === "live").length);

/** Replaces the microphone with a tone at a chosen loudness and remembers every track it hands out. */
const tuneMic = (page: Page, rms: number) =>
  page.evaluate((first) => {
    const context = new AudioContext();
    const tone = context.createOscillator();
    const gain = context.createGain();
    const out = context.createMediaStreamDestination();
    tone.connect(gain).connect(out);
    tone.start();
    window.mic = { tracks: [], loudness: (v) => (gain.gain.value = v * Math.SQRT2) };
    window.mic.loudness(first);
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = out.stream.clone();
      window.mic.tracks.push(...stream.getTracks());
      return stream;
    };
  }, rms);

test.beforeEach(resetScript);

test("hears silence, faint and clear sound, and asks for the mic only on tap", async ({ browser }) => {
  const page = await signIn(browser, "Helper · Amit");
  await tuneMic(page, 0);
  await openSettings(page);
  await expect(button(page, "Test mic")).toBeVisible();
  expect(await page.evaluate(() => window.mic.tracks.length)).toBe(0); // looking at the settings opens nothing

  await button(page, "Test mic").click();
  await expect(result(page)).toContainText("Say something");
  await expect(result(page)).toContainText("I can't hear anything"); // after a few quiet seconds
  await page.evaluate(() => window.mic.loudness(0.008));
  await expect(result(page)).toContainText("it's faint");
  await page.evaluate(() => window.mic.loudness(0.1));
  await expect(result(page)).toContainText("Sound is coming through clearly");
  await button(page, "Stop").click();
  await expect(button(page, "Test again")).toBeFocused(); // same button throughout, so focus stays
  await expect(result(page)).toContainText("Sound is coming through clearly");
  expect(await liveTracks(page)).toBe(0);

  // A second try starts from nothing, and stopping at once is not called a broken mic.
  await page.evaluate(() => window.mic.loudness(0));
  await button(page, "Test again").click();
  await button(page, "Stop").click();
  await expect(result(page)).toContainText("too short to tell");

  // Nobody has to tap Stop.
  await button(page, "Test again").click();
  await expect(button(page, "Stop")).toBeVisible();
  await expect(button(page, "Test again")).toBeVisible();
  await expect(result(page)).toContainText("I can't hear anything");
  expect(await liveTracks(page)).toBe(0);
});

test("sends nothing, leaves the order alone and hands the mic back for speaking", async ({ browser }) => {
  const page = await signIn(browser, "Helper · Amit");
  await script([RICE]);
  await speak(page);
  const total = page.locator(".dock-panel .text-title-2");
  await expect(total).toHaveText("₹100");
  await page.waitForTimeout(1_500); // let the turn and its spoken reply finish
  await resetScript();

  const requests: string[] = [];
  page.on("request", (r) => new URL(r.url()).origin === new URL(page.url()).origin && requests.push(`${r.method()} ${new URL(r.url()).pathname}`));
  await openSettings(page);
  await button(page, "Test mic").click(); // the browser's own fake microphone, through the real getUserMedia
  await expect(result(page)).toContainText("Sound is coming through clearly");
  await button(page, "Stop").click();
  await page.waitForTimeout(500);
  expect(requests.filter((r) => r !== "GET /recorder-worklet.js")).toEqual([]);
  expect(await providerCalls()).toEqual([]);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /mic/i.test(k)))).toEqual([]);

  await settings(page).getByRole("button", { name: "Close" }).click();
  await expect(total).toHaveText("₹100");
  await expect(page.locator("li[id^=line-]")).toHaveCount(1);
  await script([{ transcript: "एक Diet Coke", actions: [{ said: "Diet Coke", products: ["@Diet Coke"], quantity: 1, unit: "bottle" }] }]);
  await speak(page);
  await expect(page.locator("li[id^=line-]")).toHaveCount(2);
});

test("closing turns the mic off, even while the browser is still asking", async ({ browser }) => {
  const page = await signIn(browser, "Helper · Amit");
  await tuneMic(page, 0.1);
  await openSettings(page);
  await button(page, "Test mic").click();
  await expect(result(page)).toContainText("Sound is coming through clearly");
  expect(await liveTracks(page)).toBe(1);
  await page.keyboard.press("Escape");
  await expect(settings(page)).toBeHidden();
  expect(await liveTracks(page)).toBe(0);

  // The answer to the permission question arrives after the sheet is gone.
  await page.evaluate(() => {
    const open = navigator.mediaDevices.getUserMedia;
    navigator.mediaDevices.getUserMedia = async (c) => {
      await new Promise((r) => setTimeout(r, 800));
      return open(c);
    };
  });
  await openSettings(page);
  await button(page, "Test mic").click();
  await expect(result(page)).toContainText("choose Allow");
  await settings(page).getByRole("button", { name: "Close" }).click();
  await expect.poll(() => page.evaluate(() => window.mic.tracks.length)).toBe(2);
  await expect.poll(() => liveTracks(page)).toBe(0);
});

test("a really blocked mic: how to allow it, and the page notices when you do", async () => {
  // Full Chromium without the auto-accept flag refuses for real until the permission is granted.
  // (The default headless shell has no permission handling at all.)
  const strict = await chromium.launch({ channel: "chromium", args: ["--use-fake-device-for-media-stream"] });
  try {
    const page = await signIn(strict, "Helper · Amit", { permissions: [], baseURL: test.info().project.use.baseURL, viewport: { width: 390, height: 844 } });
    await openSettings(page);
    await button(page, "Test mic").click();
    await expect(result(page)).toContainText("blocked for this site");
    await expect(result(page).getByRole("listitem")).toHaveCount(3);
    await expect(result(page)).toContainText("you can type the order");
    await check(page, "blocked help at 390");
    await page.context().grantPermissions(["microphone"]);
    await expect(result(page)).toContainText("The microphone is allowed now");
    await button(page, "Test mic").click();
    await expect(result(page)).toContainText("Sound is coming through clearly");
  } finally {
    await strict.close();
  }
});

test("other failures name their own way out", async ({ browser }) => {
  const page = await signIn(browser, "Helper · Amit");
  await openSettings(page);
  const failWith = (name: string) => page.evaluate((n) => (navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", n))), name);
  for (const [name, text] of [["NotFoundError", "No microphone was found"], ["NotReadableError", "Close other apps using it"], ["NotAllowedError", "your phone is blocking the browser"]] as const) {
    await failWith(name); // the site has permission here, so a refusal can only come from the phone
    await settings(page).getByRole("button", { name: /^Test/ }).click();
    await expect(result(page)).toContainText(text);
  }
  await tuneMic(page, 0.1);
  // Playwright's offline switch does not cover the audio script's own loader, so fail that as a browser would.
  await page.context().setOffline(true);
  await page.evaluate(() => {
    const load = AudioWorklet.prototype.addModule;
    AudioWorklet.prototype.addModule = function (...args) {
      return navigator.onLine ? load.apply(this, args) : Promise.reject(new DOMException("Unable to load a worklet's module.", "AbortError"));
    };
  });
  await settings(page).getByRole("button", { name: /^Test/ }).click();
  await expect(result(page)).toContainText("You're offline");
  expect(await liveTracks(page)).toBe(0);
  await page.context().setOffline(false);
  await settings(page).getByRole("button", { name: /^Test/ }).click();
  await expect(result(page)).toContainText("Sound is coming through clearly");
});

for (const width of [320, 360, 390]) {
  test(`${width}: the check fits, also with 200 % text`, async ({ browser }) => {
    const page = await signIn(browser, "Helper · Amit", { viewport: { width, height: 740 }, reducedMotion: "reduce" });
    await tuneMic(page, 0.1);
    await openSettings(page);
    await expect(button(page, "Test mic")).toBeInViewport();
    await check(page, "voice settings");
    await button(page, "Test mic").click();
    await expect(result(page)).toContainText("Sound is coming through clearly");
    await expect(button(page, "Stop")).toBeInViewport();
    await check(page, "listening");
    await doubleText(page);
    await page.waitForTimeout(100);
    const sideways = await settings(page).evaluate((d) => [d, ...d.querySelectorAll("*")].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible" && !e.classList.contains("sr-only")).map((e) => e.className));
    expect(sideways).toEqual([]);
    await button(page, "Stop").click();
    await expect(button(page, "Test again")).toBeVisible();
  });
}
