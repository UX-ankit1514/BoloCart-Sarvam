import { route } from "@/lib/server/http";
import { idSchema, productUpdateSchema } from "@/lib/validation/schemas";
import { updateProduct } from "@/lib/server/services/inventory";

export const PATCH = route({ auth: "member", roles: ["OWNER"], schema: productUpdateSchema }, async ({ auth, body, params }) =>
  updateProduct(auth, idSchema.parse(params.id), body),
);
