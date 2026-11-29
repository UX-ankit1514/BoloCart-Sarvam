import { route } from "@/lib/server/http";
import { profileSchema } from "@/lib/validation/schemas";
import { updateProfile } from "@/lib/server/services/stores";

export const PATCH = route({ auth: "member", schema: profileSchema }, async ({ auth, body }) => updateProfile(auth, body.displayName));
