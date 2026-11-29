import { route } from "@/lib/server/http";
import { memberRefSchema } from "@/lib/validation/schemas";
import { revokeMember } from "@/lib/server/services/team";

export const POST = route({ auth: "member", roles: ["OWNER"], schema: memberRefSchema }, async ({ auth, body }) => revokeMember(auth, body.uid));
