import { route } from "@/lib/server/http";
import { finalizeSchema, idSchema } from "@/lib/validation/schemas";
import { finalizeOrder } from "@/lib/server/services/orders";

export const POST = route({ auth: "member", roles: ["OWNER"], schema: finalizeSchema }, async ({ auth, body, params }) =>
  finalizeOrder(auth, idSchema.parse(params.id), body),
);
