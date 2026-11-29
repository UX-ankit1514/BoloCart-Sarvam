import { route } from "@/lib/server/http";
import { AppError } from "@/lib/server/errors";
import { handleTool, TOOL_NAMES, verifyToolSecret, type ToolName } from "@/lib/server/services/voice";

/**
 * Bolna custom-function callback. Authenticated by the shared Bearer secret
 * (BOLNA_TOOL_AUTH_SECRET) AND bound to a server-minted voice session token.
 */
export const POST = route({ auth: "none", perMinute: 240 }, async ({ req, body, params }) => {
  verifyToolSecret(req);
  const tool = params.tool as ToolName;
  if (!TOOL_NAMES.includes(tool)) throw new AppError("NOT_FOUND", "Unknown tool");
  return handleTool(tool, body);
});
