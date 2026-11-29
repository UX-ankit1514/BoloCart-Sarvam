// Synthetic demo catalog (PRD §31). All prices and stock are ILLUSTRATIVE,
// not current market prices. Deliberately includes ambiguous variants
// (Maggi, Kurkure, Lay's, Pepsi, milk, biscuits, oil) to demonstrate clarification,
// and a few products at/near their low-stock threshold.
import type { Product } from "./types";

type Seed = Omit<Product, "priceVersion" | "isActive" | "taxConfiguration"> & { taxConfiguration?: Product["taxConfiguration"] };

const loose = (
  productId: string,
  name: string,
  aliases: string[],
  category: string,
  pricePerKgRupees: number,
  stockKg: number,
  thresholdKg: number,
  liquid = false,
): Seed => ({
  productId,
  name,
  aliases,
  category,
  variant: null,
  packSize: null,
  baseUnit: liquid ? "ml" : "g",
  sellUnit: liquid ? "l" : "kg",
  unitsPerSellUnit: 1000,
  sellingPricePaise: pricePerKgRupees * 100,
  availableStockBaseUnits: Math.round(stockKg * 1000),
  lowStockThresholdBaseUnits: Math.round(thresholdKg * 1000),
});

const packed = (
  productId: string,
  name: string,
  variant: string,
  pack: { value: number; unit: "g" | "ml" } | null,
  aliases: string[],
  category: string,
  priceRupees: number,
  stock: number,
  threshold: number,
  sellUnit: Product["sellUnit"] = "packet",
): Seed => ({
  productId,
  name,
  aliases,
  category,
  variant,
  packSize: pack,
  baseUnit: "unit",
  sellUnit,
  unitsPerSellUnit: 1,
  sellingPricePaise: Math.round(priceRupees * 100),
  availableStockBaseUnits: stock,
  lowStockThresholdBaseUnits: threshold,
});

const SEEDS: Seed[] = [
  // Loose goods (₹ per kg / per litre) — PRD §31 example prices.
  loose("rice-loose", "Rice", ["chawal", "chaawal", "chaval", "चावल", "rice"], "Rice and grains", 200, 150, 10),
  loose("sugar-loose", "Sugar", ["cheeni", "chini", "shakkar", "चीनी", "शक्कर", "sugar"], "Loose groceries", 100, 50, 5),
  loose("atta-loose", "Atta", ["aata", "atta", "gehun atta", "wheat flour", "आटा"], "Flour", 60, 50, 5),
  loose("toor-dal", "Toor Dal", ["dal", "daal", "toor", "tuvar dal", "arhar dal", "arhar", "दाल", "तूर दाल", "अरहर दाल"], "Pulses", 100, 50, 5),
  loose("moong-dal", "Moong Dal", ["moong", "mung dal", "मूंग दाल", "मूंग"], "Pulses", 120, 30, 3),
  loose("masoor-dal", "Masoor Dal", ["masoor", "masur dal", "मसूर दाल", "मसूर"], "Pulses", 90, 2.5, 3),
  loose("chana-dal", "Chana Dal", ["chana", "चना दाल", "चना"], "Pulses", 80, 25, 3),
  loose("mustard-oil-loose", "Mustard Oil", ["sarson tel", "sarson ka tel", "sarso tel", "kachi ghani", "सरसों तेल", "सरसों का तेल", "tel"], "Cooking oil", 180, 40, 5, true),

  // Packaged goods (₹ per packet / bottle / piece).
  packed("tata-salt-1kg", "Tata Salt", "1 kg", { value: 1000, unit: "g" }, ["namak", "salt", "नमक"], "Loose groceries", 28, 40, 5),
  packed("amul-taaza-500ml", "Amul Taaza Milk", "500 ml", { value: 500, unit: "ml" }, ["milk", "doodh", "dudh", "दूध", "amul doodh"], "Dairy", 27, 24, 6),
  packed("amul-taaza-1l", "Amul Taaza Milk", "1 L", { value: 1000, unit: "ml" }, ["milk", "doodh", "dudh", "दूध", "amul doodh"], "Dairy", 54, 12, 4),
  packed("amul-butter-100g", "Amul Butter", "100 g", { value: 100, unit: "g" }, ["butter", "makhan", "makkhan", "मक्खन"], "Dairy", 58, 10, 3),
  packed("tata-tea-250g", "Tata Tea Premium", "250 g", { value: 250, unit: "g" }, ["chai", "chai patti", "tea", "चाय", "चाय पत्ती"], "Beverages", 150, 15, 3),
  packed("fortune-sunflower-1l", "Fortune Sunflower Oil", "1 L", { value: 1000, unit: "ml" }, ["refined", "refined oil", "sunflower oil", "fortune", "tel"], "Cooking oil", 160, 20, 4),
  packed("diet-coke-500ml", "Diet Coke", "500 ml", { value: 500, unit: "ml" }, ["diet coke", "coke diet", "डाइट कोक"], "Beverages", 50, 30, 6, "bottle"),
  packed("pepsi-500ml", "Pepsi", "500 ml", { value: 500, unit: "ml" }, ["pepsi", "पेप्सी"], "Beverages", 35, 24, 6, "bottle"),
  packed("pepsi-750ml", "Pepsi", "750 ml", { value: 750, unit: "ml" }, ["pepsi", "पेप्सी"], "Beverages", 45, 18, 6, "bottle"),
  packed("maggi-35g", "Maggi Masala Noodles", "35 g", { value: 35, unit: "g" }, ["maggi", "maggie", "मैगी"], "Snacks", 10, 40, 10),
  packed("maggi-70g", "Maggi Masala Noodles", "70 g", { value: 70, unit: "g" }, ["maggi", "maggie", "मैगी"], "Snacks", 20, 6, 5),
  packed("kurkure-40g", "Kurkure Masala Munch", "40 g", { value: 40, unit: "g" }, ["kurkure", "कुरकुरे"], "Snacks", 10, 30, 8),
  packed("kurkure-90g", "Kurkure Masala Munch", "90 g", { value: 90, unit: "g" }, ["kurkure", "कुरकुरे"], "Snacks", 20, 20, 6),
  packed("lays-classic-26g", "Lay's Classic Salted", "26 g", { value: 26, unit: "g" }, ["lays", "chips", "lays classic", "लेज़"], "Snacks", 10, 30, 8),
  packed("lays-classic-52g", "Lay's Classic Salted", "52 g", { value: 52, unit: "g" }, ["lays", "chips", "lays classic", "लेज़"], "Snacks", 20, 18, 6),
  packed("lays-magic-masala-52g", "Lay's Magic Masala", "52 g", { value: 52, unit: "g" }, ["lays", "chips", "magic masala", "blue lays", "लेज़"], "Snacks", 20, 4, 5),
  packed("parle-g-65g", "Parle-G Biscuits", "65 g", { value: 65, unit: "g" }, ["parle g", "parle", "parleg", "biscuit", "biskut", "पारले जी"], "Biscuits", 10, 50, 10),
  packed("good-day-100g", "Britannia Good Day", "100 g", { value: 100, unit: "g" }, ["good day", "goodday", "biscuit", "biskut"], "Biscuits", 30, 3, 5),
  packed("britannia-bread-400g", "Britannia Bread", "400 g", { value: 400, unit: "g" }, ["bread", "double roti", "ब्रेड"], "Bakery", 45, 10, 3),
  packed("surf-excel-500g", "Surf Excel Easy Wash", "500 g", { value: 500, unit: "g" }, ["surf", "surf excel", "washing powder", "sarf"], "Household", 65, 12, 3),
  packed("eggs", "Eggs", "1 pc", null, ["anda", "ande", "egg", "eggs", "अंडा", "अंडे"], "Dairy", 7, 60, 12, "piece"),
];

export const DEMO_CATALOG: Product[] = SEEDS.map((s) => ({
  ...s,
  priceVersion: 1,
  isActive: true,
  taxConfiguration: s.taxConfiguration ?? { mode: "NONE", rateBasisPoints: 0 },
}));
