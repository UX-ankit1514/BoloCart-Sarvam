import { route } from "@/lib/server/http";
import { idSchema } from "@/lib/validation/schemas";
import { getReview } from "@/lib/server/services/orders";

export const GET = route({ auth: "member", roles: ["OWNER"] }, async ({ auth, params }) => getReview(auth, idSchema.parse(params.id)));
