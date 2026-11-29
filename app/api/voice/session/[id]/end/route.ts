import { route } from "@/lib/server/http";
import { endVoiceSession } from "@/lib/server/services/voice";

export const POST = route({ auth: "member" }, async ({ auth, params }) => endVoiceSession(auth, String(params.id).slice(0, 64)));
