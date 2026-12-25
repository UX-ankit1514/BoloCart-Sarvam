import { route } from "@/lib/server/http";
import { cancelVoiceTurn, getVoiceTurn } from "@/lib/server/services/voice-turns";
import { idSchema } from "@/lib/validation/schemas";

/** After a dropped connection: what happened to my recording? Never calls the provider. */
export const GET = route({ auth: "member", perMinute: 60 }, async ({ auth, params }) => getVoiceTurn(auth, idSchema.parse(params.id)));

/** Cancel a turn that is still being worked on. */
export const DELETE = route({ auth: "member", perMinute: 30 }, async ({ auth, params }) => cancelVoiceTurn(auth, idSchema.parse(params.id)));
