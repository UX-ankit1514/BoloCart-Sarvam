import { route } from "@/lib/server/http";
import { revokeInvite } from "@/lib/server/services/team";

export const POST = route({ auth: "member", roles: ["OWNER"] }, async ({ auth }) => revokeInvite(auth));
