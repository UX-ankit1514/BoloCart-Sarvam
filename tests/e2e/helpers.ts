import type { Browser, BrowserContextOptions, Page } from "@playwright/test";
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
