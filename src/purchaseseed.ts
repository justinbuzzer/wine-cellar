// Bottles handed to Add a purchase from another page (Arrivals: bottles in a photo that
// weren't on their way). Kept in memory only, and taken once.

import type { LabelResult } from "./label";
import type { Location } from "./locations";

export interface PurchaseSeed {
  lines: { label: LabelResult; bottles: number; price: string; check: string | null }[];
  /** From a delivery note or invoice, when it was one. */
  merchant?: string;
  date?: string;
  /** They're here already: where they went. */
  where: Location;
  spot: string | null | undefined;
}

let seed: PurchaseSeed | null = null;

export function seedPurchase(s: PurchaseSeed) {
  seed = s;
}

export function takePurchaseSeed(): PurchaseSeed | null {
  const s = seed;
  seed = null;
  return s;
}
