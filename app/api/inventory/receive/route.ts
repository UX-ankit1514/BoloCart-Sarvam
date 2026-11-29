import { route } from "@/lib/server/http";
import { receiveSchema } from "@/lib/validation/schemas";
import { confirmReceipt } from "@/lib/server/services/inventory";

export const POST = route({ auth: "member", roles: ["OWNER"], schema: receiveSchema }, async ({ auth, body }) =>
  confirmReceipt(auth, body.receiptId, body.expectedRevision),
);
