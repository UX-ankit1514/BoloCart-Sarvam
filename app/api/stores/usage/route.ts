import { route } from "@/lib/server/http";
import { getUsageToday } from "@/lib/server/services/stores";
import { istDate } from "@/lib/server/util";

export const GET = route({ auth: "member", roles: ["OWNER"] }, async ({ auth }) => getUsageToday(auth, istDate()));
