import { route } from "@/lib/server/http";
import { receiptCreateSchema } from "@/lib/validation/schemas";
import { createReceipt } from "@/lib/server/services/inventory";

export const POST = route({ auth: "member", roles: ["OWNER"], schema: receiptCreateSchema }, async ({ auth, body }) => createReceipt(auth, body.receiptId));
