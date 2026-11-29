import { route } from "@/lib/server/http";
import { createStoreSchema, updateStoreSchema } from "@/lib/validation/schemas";
import { createStore, updateStore } from "@/lib/server/services/stores";

export const POST = route({ auth: "user", schema: createStoreSchema, perMinute: 10 }, async ({ auth, body }) => createStore(auth, body));
export const PATCH = route({ auth: "member", roles: ["OWNER"], schema: updateStoreSchema }, async ({ auth, body }) => updateStore(auth, body));
