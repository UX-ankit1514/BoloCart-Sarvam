import { route } from "@/lib/server/http";
import { createOrderSchema } from "@/lib/validation/schemas";
import { createDraft } from "@/lib/server/services/orders";

export const POST = route({ auth: "member", schema: createOrderSchema, perMinute: 60 }, async ({ auth, body }) => createDraft(auth, body.orderId));
