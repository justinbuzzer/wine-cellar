// Preferences kept in the workbook's "App Settings" table (Setting / Value), next
// to the storage layout, so every device uses the same: your places and currency,
// which extras are on, purchase defaults and the stocktake reminder. You can change
// the values there in Excel too. A setting that isn't there yet keeps the default.
// Pure (type-only imports), so it can be unit-tested.

import type { Cell } from "./data";
import type { Location } from "./locations";

/** Extras that can be switched off (a new cellar starts with them off). */
export interface Features {
  groupBuys: boolean;
  /** Sell bottles, sale lists, "for sale". */
  selling: boolean;
  /** Hold bottles for a tasting, the pull list. */
  reserving: boolean;
  blind: boolean;
  stocktake: boolean;
}

export interface AppPrefs {
  /** GST added to "before GST" prices and by the invoice reader, in %. */
  gstRate: number;
  /** Where Add a purchase sends bottles unless you choose. */
  defaultWhere: Location;
  /** Add a purchase starts with "Not yet arrived" ticked. */
  defaultNya: boolean;
  /** Remind me to do a stocktake every N months (0 = never). */
  stocktakeMonths: number;
  /** The wine store (rented boxes) and home: what they're called and whether you use them. */
  storeName: string;
  homeName: string;
  storeOn: boolean;
  homeOn: boolean;
  /** Prices are in this currency (a code like SGD). */
  currency: string;
  features: Features;
}

export const ALL_FEATURES: Features = { groupBuys: true, selling: true, reserving: true, blind: true, stocktake: true };
export const NO_FEATURES: Features = { groupBuys: false, selling: false, reserving: false, blind: false, stocktake: false };

export const DEFAULT_PREFS: AppPrefs = {
  gstRate: 9,
  defaultWhere: "K Cellars",
  defaultNya: true,
  stocktakeMonths: 6,
  storeName: "K Cellars",
  homeName: "Home",
  storeOn: true,
  homeOn: true,
  currency: "SGD",
  features: ALL_FEATURES,
};

const KEYS: Record<Exclude<keyof AppPrefs, "features">, string> = {
  gstRate: "GST rate %",
  defaultWhere: "Purchases go to",
  defaultNya: "Purchases not yet arrived",
  stocktakeMonths: "Stocktake reminder months",
  storeName: "Wine store name",
  homeName: "Home name",
  storeOn: "Wine store in use",
  homeOn: "Home in use",
  currency: "Currency",
};

export const FEATURE_LABELS: Record<keyof Features, string> = {
  groupBuys: "Group Buys",
  selling: "Selling",
  reserving: "Reserving for tastings",
  blind: "Blind tastings",
  stocktake: "Stocktakes",
};

export const CURRENCIES = ["SGD", "AUD", "CAD", "CHF", "CNY", "EUR", "GBP", "HKD", "JPY", "MYR", "NZD", "USD"] as const;

export const STOCKTAKE_EVERY = [0, 3, 6, 12] as const;

export function prefsFromRows(rows: Record<string, Cell>[]): AppPrefs {
  const v = new Map(rows.map((r) => [String(r["Setting"] ?? "").trim().toLowerCase(), r["Value"]]));
  const raw = (label: string) => v.get(label.toLowerCase());
  const get = (k: keyof typeof KEYS) => raw(KEYS[k]);
  const num = (c: Cell | undefined, min: number, max: number, dflt: number) => {
    const n = typeof c === "number" ? c : Number(String(c ?? "").replace(/[^0-9.]/g, ""));
    return String(c ?? "").trim() !== "" && Number.isFinite(n) && n >= min && n <= max ? n : dflt;
  };
  const yes = (c: Cell | undefined, dflt: boolean) => {
    const s = String(c ?? "").trim();
    return s ? /^(yes|y|true|1|on)$/i.test(s) : dflt;
  };
  const text = (c: Cell | undefined, dflt: string) => String(c ?? "").trim() || dflt;

  const homeName = text(get("homeName"), DEFAULT_PREFS.homeName);
  const homeOn = yes(get("homeOn"), true);
  const storeOn = yes(get("storeOn"), true) || !homeOn;
  const where = String(get("defaultWhere") ?? "").trim().toLowerCase();
  let defaultWhere: Location = !where ? DEFAULT_PREFS.defaultWhere : where === "home" || where === homeName.toLowerCase() ? "Home" : "K Cellars";
  if (!storeOn) defaultWhere = "Home";
  if (!homeOn) defaultWhere = "K Cellars";
  const currency = text(get("currency"), DEFAULT_PREFS.currency).toUpperCase();
  return {
    gstRate: num(get("gstRate"), 0, 50, DEFAULT_PREFS.gstRate),
    defaultWhere,
    defaultNya: yes(get("defaultNya"), DEFAULT_PREFS.defaultNya),
    stocktakeMonths: Math.round(num(get("stocktakeMonths"), 0, 60, DEFAULT_PREFS.stocktakeMonths)),
    storeName: text(get("storeName"), DEFAULT_PREFS.storeName),
    homeName,
    storeOn,
    homeOn,
    currency: /^[A-Z]{3}$/.test(currency) ? currency : DEFAULT_PREFS.currency,
    features: Object.fromEntries(
      (Object.keys(FEATURE_LABELS) as (keyof Features)[]).map((k) => [k, yes(raw(FEATURE_LABELS[k]), true)]),
    ) as unknown as Features,
  };
}

/** Rows to write to the settings table. */
export function prefsRows(p: AppPrefs): [string, Cell][] {
  return [
    [KEYS.gstRate, p.gstRate],
    [KEYS.defaultWhere, p.defaultWhere === "Home" ? p.homeName : p.storeName],
    [KEYS.defaultNya, p.defaultNya ? "Yes" : "No"],
    [KEYS.stocktakeMonths, p.stocktakeMonths],
    [KEYS.storeName, p.storeName],
    [KEYS.homeName, p.homeName],
    [KEYS.storeOn, p.storeOn ? "Yes" : "No"],
    [KEYS.homeOn, p.homeOn ? "Yes" : "No"],
    [KEYS.currency, p.currency],
    ...(Object.keys(FEATURE_LABELS) as (keyof Features)[]).map((k): [string, Cell] => [FEATURE_LABELS[k], p.features[k] ? "On" : "Off"]),
  ];
}

/** Prefs from an older copy of the app (saved on this device) with every field filled in. */
export function fullPrefs(p: Partial<AppPrefs> | undefined): AppPrefs {
  return { ...DEFAULT_PREFS, ...p, features: { ...ALL_FEATURES, ...p?.features } };
}

/** Whole months from one "YYYY-MM-DD" to another. */
export function monthsBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  return (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0);
}
