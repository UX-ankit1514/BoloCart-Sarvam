"use client";
import { useCallback, useEffect, useState } from "react";
import type { CatalogProduct } from "@/lib/domain/types";
import { api } from "./api";
import { localStore } from "./local-store";

async function fetchCatalog(prefix: string, apply: (products: CatalogProduct[], cached: boolean) => void, isCancelled: () => boolean) {
  const key = `${prefix}catalog`;
  const local = await localStore.get<CatalogProduct[]>(key);
  if (local?.length && !isCancelled()) apply(local, true);
  try {
    const res = await api<{ products: CatalogProduct[] }>("/api/catalog");
    if (!isCancelled()) apply(res.products, false);
    await localStore.set(key, res.products);
  } catch {
    /* offline: keep the cached copy */
  }
}

/** Helper-safe catalog from the API, cached on device for offline manual entry (prices provisional). */
export function useCatalog(prefix: string) {
  const [state, setState] = useState<{ products: CatalogProduct[]; cached: boolean }>({ products: [], cached: false });
  useEffect(() => {
    let cancelled = false;
    void fetchCatalog(prefix, (products, cached) => setState({ products, cached }), () => cancelled);
    return () => {
      cancelled = true;
    };
  }, [prefix]);
  const reload = useCallback(() => fetchCatalog(prefix, (products, cached) => setState({ products, cached }), () => false), [prefix]);
  return { products: state.products, cached: state.cached, reload };
}
