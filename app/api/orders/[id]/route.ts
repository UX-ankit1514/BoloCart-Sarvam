import { route } from "@/lib/server/http";
import { actionBatchSchema, idSchema } from "@/lib/validation/schemas";
import { applyActions } from "@/lib/server/services/orders";
import type { OrderAction } from "@/lib/domain/order-actions";

export const PATCH = route({ auth: "member", schema: actionBatchSchema, perMinute: 180 }, async ({ auth, body, params }) => {
  const out = await applyActions(auth, idSchema.parse(params.id), { ...body, actions: body.actions as OrderAction[] });
  return { result: out.result, revision: out.order.revision, status: out.order.status, replayed: out.replayed };
});
