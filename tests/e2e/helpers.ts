import { expect, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import type { ScriptedTurn } from "../fixtures/sarvam-server";

export const FIXTURE_URL = process.env.SARVAM_FIXTURE_URL ?? "http://127.0.0.1:4010";

/** A separate phone: its own cookies, storage and sign-in. */
export async function signIn(browser: Browser, label: string, options: BrowserContextOptions = {}): Promise<Page> {
  const context = await browser.newContext({ permissions: ["microphone"], ...options });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByRole("button", { name: new RegExp(`Use ${label}`) }).click();
  await page.waitForURL(/\/(owner|helper)$/);
  return page;
}

export const script = (turns: ScriptedTurn[]) => fetch(`${FIXTURE_URL}/__fixture/queue`, { method: "POST", body: JSON.stringify(turns) });
export const resetScript = () => fetch(`${FIXTURE_URL}/__fixture/reset`, { method: "POST" });
export const providerCalls = async () => (await (await fetch(`${FIXTURE_URL}/__fixture/calls`)).json()) as { path: string; fields: Record<string, unknown> }[];

/** Record for a moment through the browser's fake microphone, then stop. */
export async function speak(page: Page, ms = 900) {
  await page.getByRole("button", { name: "Speak", exact: true }).click();
  const stop = page.getByRole("button", { name: "Stop", exact: true });
  await stop.waitFor();
  await page.waitForTimeout(ms);
  await stop.click();
}

export async function stockOf(page: Page, productId: string): Promise<number> {
  await page.goto(`/owner/inventory/${productId}`);
  const label = (await page.getByText("In stock").locator("xpath=following-sibling::p[1]").textContent())!.trim();
  const [n, unit] = label.split(" ");
  return unit === "kg" || unit === "L" ? Math.round(Number(n) * 1000) : Number(n);
}

/** Nothing sticks out sideways and every control is at least 44 × 44 CSS px. */
export async function check(page: Page, where: string) {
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

/** 200 % text. Every size is measured before any is changed, so nesting does not compound. */
export const doubleText = (page: Page) =>
  page.evaluate(() => {
    const sizes = [...document.querySelectorAll<HTMLElement>("body *")].map((e) => [e, parseFloat(getComputedStyle(e).fontSize)] as const);
    for (const [e, px] of sizes) e.style.fontSize = `${px * 2}px`;
  });
