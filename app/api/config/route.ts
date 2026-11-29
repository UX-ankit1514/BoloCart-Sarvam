import { getPublicConfig } from "@/lib/server/config";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(getPublicConfig(), { headers: { "cache-control": "no-store" } });
}
