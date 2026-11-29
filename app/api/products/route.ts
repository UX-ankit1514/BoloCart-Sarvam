import { route } from "@/lib/server/http";
import { productCreateSchema } from "@/lib/validation/schemas";
import { createProduct } from "@/lib/server/services/inventory";

export const POST = route({ auth: "member", roles: ["OWNER"], schema: productCreateSchema }, async ({ auth, body }) => createProduct(auth, body));
