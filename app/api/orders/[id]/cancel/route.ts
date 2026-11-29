import { route } from "@/lib/server/http";
import { cancelSchema, idSchema } from "@/lib/validation/schemas";
import { cancelOrder } from "@/lib/server/services/orders";

export const POST = route({ auth: "member", schema: cancelSchema }, async ({ auth, body, params }) =>
  cancelOrder(auth, idSchema.parse(params.id), body.reason),
);
