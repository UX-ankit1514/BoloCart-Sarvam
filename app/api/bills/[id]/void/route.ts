import { route } from "@/lib/server/http";
import { idSchema, voidSchema } from "@/lib/validation/schemas";
import { voidInvoice } from "@/lib/server/services/orders";

export const POST = route({ auth: "member", roles: ["OWNER"], schema: voidSchema }, async ({ auth, body, params }) =>
  voidInvoice(auth, idSchema.parse(params.id), body),
);
