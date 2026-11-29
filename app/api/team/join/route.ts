import { route } from "@/lib/server/http";
import { joinSchema } from "@/lib/validation/schemas";
import { redeemInvite } from "@/lib/server/services/team";

export const POST = route({ auth: "user", schema: joinSchema, perMinute: 20 }, async ({ auth, body, ip }) =>
  redeemInvite(auth, ip, body.code, body.displayName),
);
