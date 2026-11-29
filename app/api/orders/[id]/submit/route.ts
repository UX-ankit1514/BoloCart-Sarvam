import { route } from "@/lib/server/http";
import { idSchema, submitSchema } from "@/lib/validation/schemas";
import { submitOrder } from "@/lib/server/services/orders";

export const POST = route({ auth: "member", schema: submitSchema }, async ({ auth, body, params }) =>
  submitOrder(auth, idSchema.parse(params.id), body.submissionId, body.expectedRevision),
);
