/**
 * Creates the BoloCart voice agent in YOUR Bolna account from config/bolna-agent.template.json.
 * Nothing runs unless you invoke it. Creating an agent and placing calls may cost credits.
 *
 *   npm run bolna:sync-agent -- --dry-run   # print the payload with secrets redacted
 *   npm run bolna:sync-agent                # POST /v2/agent and print the new agent id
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
  const base = (process.env.BOLNA_CALLBACK_BASE_URL ?? "").replace(/\/$/, "");
  const secret = process.env.BOLNA_TOOL_AUTH_SECRET ?? "";
  if (!dryRun) {
    if (!process.env.BOLNA_API_KEY) throw new Error("BOLNA_API_KEY is not set");
    if (!/^https:\/\//.test(base)) throw new Error("BOLNA_CALLBACK_BASE_URL must be a public https:// URL Bolna can reach");
    if (secret.length < 24) throw new Error("BOLNA_TOOL_AUTH_SECRET must be at least 24 characters");
    if (process.env.BOLNA_AGENT_ID && !process.argv.includes("--force-new")) {
      throw new Error("BOLNA_AGENT_ID is already set. Pass --force-new to create another agent, or edit the existing one in the Bolna dashboard.");
    }
  }
  const raw = readFileSync("config/bolna-agent.template.json", "utf8")
    .replaceAll("{{CALLBACK_BASE_URL}}", dryRun ? base || "https://YOUR-PUBLIC-HOST" : base)
    .replaceAll("{{TOOL_SECRET}}", dryRun ? "<redacted>" : secret);
  const payload = JSON.parse(raw) as Record<string, unknown>;
  delete payload._comment;
  // Bolna expects the tool definitions array as a JSON string (it is passed to the LLM).
  const tasks = (payload.agent_config as { tasks: { tools_config: { api_tools: { tools: unknown } } }[] }).tasks;
  for (const t of tasks) t.tools_config.api_tools.tools = JSON.stringify(t.tools_config.api_tools.tools);

  if (dryRun) {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }
  const api = (process.env.BOLNA_API_BASE_URL ?? "https://api.bolna.ai").replace(/\/$/, "");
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
