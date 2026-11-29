/**
 * Creates the BoloCart voice agent in YOUR Bolna account from config/bolna-agent.template.json.
 * Nothing runs unless you invoke it. Creating an agent and placing calls may cost credits.
 *
 *   npm run bolna:sync-agent -- --dry-run   # print the payload with secrets redacted
 *   npm run bolna:sync-agent                # POST /v2/agent and print the new agent id
 *   npm run bolna:sync-agent -- --update    # PUT /v2/agent/{BOLNA_AGENT_ID}, e.g. after the tunnel URL changed
 *
 * Reads from the environment (.env): BOLNA_API_KEY, BOLNA_API_BASE_URL,
 * BOLNA_CALLBACK_BASE_URL (public HTTPS, e.g. a deploy or tunnel), BOLNA_TOOL_AUTH_SECRET.
 */
import { readFileSync, existsSync } from "node:fs";

function loadDotEnv() {
  if (!existsSync(".env")) return;
  for (const line of readFileSync(".env", "utf8").split("\n")) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^"|"$/g, "");
  }
}

async function main() {
  loadDotEnv();
  const dryRun = process.argv.includes("--dry-run");
  const update = process.argv.includes("--update");
  const base = (process.env.BOLNA_CALLBACK_BASE_URL ?? "").replace(/\/$/, "");
  const secret = process.env.BOLNA_TOOL_AUTH_SECRET ?? "";
  if (!dryRun) {
    if (!process.env.BOLNA_API_KEY) throw new Error("BOLNA_API_KEY is not set");
    if (!/^https:\/\//.test(base)) throw new Error("BOLNA_CALLBACK_BASE_URL must be a public https:// URL Bolna can reach");
    if (secret.length < 24) throw new Error("BOLNA_TOOL_AUTH_SECRET must be at least 24 characters");
    if (update && !process.env.BOLNA_AGENT_ID) throw new Error("--update needs BOLNA_AGENT_ID in .env");
    if (!update && process.env.BOLNA_AGENT_ID && !process.argv.includes("--force-new")) {
      throw new Error("BOLNA_AGENT_ID is already set. Use --update to refresh that agent (e.g. new tunnel URL), or --force-new to create another one.");
    }
  }
  const raw = readFileSync("config/bolna-agent.template.json", "utf8")
    .replaceAll("{{CALLBACK_BASE_URL}}", dryRun ? base || "https://YOUR-PUBLIC-HOST" : base)
    .replaceAll("{{TOOL_SECRET}}", dryRun ? "<redacted>" : secret);
  const payload = JSON.parse(raw) as Record<string, unknown>;
  delete payload._comment;
  // The v2 API takes api_tools.tools as an array and each tools_params[*].param as an
  // object of %(name)s specifiers (a stringified array was rejected live on 2026-11-29).

  if (dryRun) {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }
  const api = (process.env.BOLNA_API_BASE_URL ?? "https://api.bolna.ai").replace(/\/$/, "");
  if (update) {
    // Re-applies the template to the existing agent, e.g. after the tunnel URL changed.
    const id = process.env.BOLNA_AGENT_ID;
    const res = await fetch(`${api}/v2/agent/${encodeURIComponent(id!)}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${process.env.BOLNA_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await res.text();
    if (!res.ok) throw new Error(`Bolna returned ${res.status}: ${body.slice(0, 500)}`);
    console.log(`Updated agent ${id}: tools now call ${base}/api/voice/tools/…`);
    return;
  }
  const res = await fetch(`${api}/v2/agent`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.BOLNA_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`Bolna returned ${res.status}: ${body.slice(0, 500)}`);
  const json = JSON.parse(body) as { agent_id?: string };
  console.log(`Created agent ${json.agent_id}. Set BOLNA_AGENT_ID=${json.agent_id} in .env and restart the app.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
