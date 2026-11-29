import { route } from "@/lib/server/http";
import { adjustSchema } from "@/lib/validation/schemas";
import { adjustStock } from "@/lib/server/services/inventory";

export const POST = route({ auth: "member", roles: ["OWNER"], schema: adjustSchema }, async ({ auth, body }) => adjustStock(auth, body));
