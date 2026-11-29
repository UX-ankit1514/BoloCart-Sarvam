import { route } from "@/lib/server/http";
import { getMe } from "@/lib/server/services/stores";

export const GET = route({ auth: "user" }, async ({ auth }) => getMe(auth));
