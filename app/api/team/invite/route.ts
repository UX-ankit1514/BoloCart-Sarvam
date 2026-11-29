import { route } from "@/lib/server/http";
import { inviteSchema } from "@/lib/validation/schemas";
import { createInvite } from "@/lib/server/services/team";

export const POST = route({ auth: "member", roles: ["OWNER"], schema: inviteSchema, perMinute: 10 }, async ({ auth, body }) =>
  createInvite(auth, body.expiresInHours),
);
