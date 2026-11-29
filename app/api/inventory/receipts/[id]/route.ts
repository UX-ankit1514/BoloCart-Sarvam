import { route } from "@/lib/server/http";
import { actionBatchSchema, idSchema } from "@/lib/validation/schemas";
import { applyReceiptActions } from "@/lib/server/services/inventory";
import type { OrderAction } from "@/lib/domain/order-actions";

export const PATCH = route({ auth: "member", roles: ["OWNER"], schema: actionBatchSchema }, async ({ auth, body, params }) => {
  const out = await applyReceiptActions(auth, idSchema.parse(params.id), { ...body, actions: body.actions as OrderAction[] });
  return { result: out.result, revision: out.receipt.revision, replayed: out.replayed };
});
