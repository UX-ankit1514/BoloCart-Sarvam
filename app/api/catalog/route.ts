import { route } from "@/lib/server/http";
import { loadCatalog, toCatalogProduct } from "@/lib/server/services/common";

/** Helper-safe catalog: names, aliases, variants, units and selling rates — no stock or revenue. */
export const GET = route({ auth: "member" }, async ({ auth }) => {
  const products = (await loadCatalog(auth.storeId)).filter((p) => p.isActive).map(toCatalogProduct);
  return { products };
});
