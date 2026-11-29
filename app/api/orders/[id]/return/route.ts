import { route } from "@/lib/server/http";
import { idSchema, returnSchema } from "@/lib/validation/schemas";
import { returnOrder } from "@/lib/server/services/orders";

export const POST = route({ auth: "member", roles: ["OWNER"], schema: returnSchema }, async ({ auth, body, params }) =>
  returnOrder(auth, idSchema.parse(params.id), body.expectedRevision, body.note),
);
