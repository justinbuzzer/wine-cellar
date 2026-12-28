// Storage places. Every cellar has two: a wine store (rented boxes, with a box map)
// and home (racks). Each can be renamed or switched off in Settings › Your cellar.
// Bottles are counted in two Inventory columns, and "Qty" is a formula summing them.
// Your workbook's store columns say "K Cellars"; a cellar started in the app uses
// neutral ones ("Qty Store", "Store Box"). Inside the app the two places keep their
// fixed keys, "K Cellars" and "Home"; only what's shown on screen follows the names.

import { COLS } from "./bottlecheck";

export const LOCATIONS = ["K Cellars", "Home"] as const;
export type Location = (typeof LOCATIONS)[number];

export let COL_KC = "Qty K Cellars";
export const COL_HOME = "Qty Home";
export const LOCATION_COLUMN: Record<Location, string> = {
  "K Cellars": COL_KC,
  Home: COL_HOME,
};
/** Bottles bought on top of the ones you have, not here yet. Added the first time it's needed. */
export const COL_COMING = "On the Way";
/** Which boxes / racks hold a place's bottles (see spots.ts). */
export const SPOT_COLUMN: Record<Location, string> = { "K Cellars": "K Cellars Box", Home: "Home Rack" };

/** Formula written into Qty for new wines. */
export let QTY_FORMULA = "=[@[Qty K Cellars]]+[@[Qty Home]]";

/** The wine store's columns in a cellar started in the app. */
export const NEUTRAL_STORE = { qty: "Qty Store", spots: "Store Box" } as const;

/** A cellar started in the app: its Inventory has "Qty Store" rather than "Qty K Cellars". */
export const usesNeutralColumns = (headers: readonly string[]): boolean =>
  !headers.includes("Qty K Cellars") && headers.includes(NEUTRAL_STORE.qty);

/** Points every read and write at the open workbook's wine store columns. */
export function setColumns(neutral: boolean): void {
  COL_KC = neutral ? NEUTRAL_STORE.qty : "Qty K Cellars";
  LOCATION_COLUMN["K Cellars"] = COL_KC;
  SPOT_COLUMN["K Cellars"] = neutral ? NEUTRAL_STORE.spots : "K Cellars Box";
  QTY_FORMULA = `=[@[${COL_KC}]]+[@[${COL_HOME}]]`;
  COLS.kc = COL_KC;
}

// ---- What the places are called, and which are in use ----------------------

const NAMES: Record<Location, string> = { "K Cellars": "K Cellars", Home: "Home" };
const ON: Record<Location, boolean> = { "K Cellars": true, Home: true };

/** What a place is called on screen. */
export const placeName = (l: Location): string => NAMES[l];
/** The places in use, wine store first. */
export const activeLocations = (): Location[] => LOCATIONS.filter((l) => ON[l]);
export const isActive = (l: Location): boolean => ON[l];
/** Both places in use: bottles can move between them. */
export const bothPlaces = (): boolean => ON["K Cellars"] && ON.Home;

/** Follows the workbook's settings (set while the app renders, like the box names). */
export function setPlaces(p: { storeName: string; homeName: string; storeOn: boolean; homeOn: boolean }): void {
  NAMES["K Cellars"] = p.storeName.trim() || "Wine store";
  NAMES.Home = p.homeName.trim() || "Home";
  ON.Home = p.homeOn;
  ON["K Cellars"] = p.storeOn || !p.homeOn; // never both off
}
