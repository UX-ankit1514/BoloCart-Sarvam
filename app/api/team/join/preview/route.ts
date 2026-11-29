import { route } from "@/lib/server/http";
import { joinSchema } from "@/lib/validation/schemas";
import { previewInvite } from "@/lib/server/services/team";

export const POST = route({ auth: "user", schema: joinSchema, perMinute: 20 }, async ({ auth, body, ip }) => previewInvite(auth, ip, body.code));
