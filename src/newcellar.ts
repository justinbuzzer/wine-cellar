// Start a new cellar: a workbook in the person's own OneDrive with the Inventory and
// Tasted tables, the dropdown lists and their settings (places, currency, and the
// extras switched off to start simple). Used by friends who have no workbook yet.

import { config } from "./config";
import { TASTING_COLUMNS } from "./data";
import { BLIND_COLUMNS } from "./blindmodel";
import { createFile, withSession, type DriveItem } from "./graph";
import { COL_HOME, NEUTRAL_STORE } from "./locations";
import { DEFAULT_PREFS, NO_FEATURES, type AppPrefs } from "./prefs";
import { savePrefs } from "./settings";
import { buildXlsx, colName } from "./xlsxlite";

export interface CellarSetup {
  storeOn: boolean;
  storeName: string;
  homeOn: boolean;
  homeName: string;
  currency: string;
}

/** Inventory columns, in a sensible order for anyone who opens the sheet. */
export const NEW_INVENTORY = [
  "WineID", "Producer", "Name", "Vintage", "Type", "Country", "Region", "Location", "Varietal", "Blend",
  "Alcohol %", "Price", "Source", "Year Purchased", "Status", "Remarks",
  "Qty", NEUTRAL_STORE.qty, COL_HOME, NEUTRAL_STORE.spots, "Home Rack", "Loc",
];

export const NEW_TASTED = [...TASTING_COLUMNS, ...BLIND_COLUMNS];

/** The dropdown lists (the usual tasting terms), on a "Lists" sheet. */
export const NEW_LISTS: Record<string, string[]> = {
  List_Type: ["White", "Red", "Orange", "Rose", "Sweet", "Sparkling", "Fortified"],
  List_Blend: ["Blend", "Single Variety", "Majority Single Variety (80%)"],
  List_Dryness: ["Dry", "Off-Dry", "Medium-Dry", "Medium-Sweet", "Sweet", "Luscious"],
  List_Intensity: ["Light", "Medium (-)", "Medium", "Medium (+)", "Pronounced"],
  List_Acid: ["Low", "Medium (-)", "Medium", "Medium (+)", "High"],
  List_Tannin: ["Low", "Medium (-)", "Medium", "Medium (+)", "High", "-"],
  List_Body: ["Light", "Medium (-)", "Medium", "Medium (+)", "Full"],
  List_Finish: ["Short", "Medium (-)", "Medium", "Medium (+)", "Long"],
  List_Status: ["NYA"],
};

/** The blank workbook, before Excel turns the headers into tables. */
export function blankCellar(): Blob {
  const lists = Object.entries(NEW_LISTS);
  const height = Math.max(...lists.map(([, v]) => v.length)) + 1;
  const listRows = Array.from({ length: height }, (_, r) =>
    lists.map(([name, values]) => (r === 0 ? name.replace(/^List_/, "") : values[r - 1] ?? "")),
  );
  return buildXlsx(
    [
      { name: config.tables.inventory, rows: [NEW_INVENTORY] },
      { name: config.tables.tastings, rows: [NEW_TASTED] },
      { name: "Lists", rows: listRows },
    ],
    lists.map(([name, values], i) => ({ name, ref: `Lists!$${colName(i)}$2:$${colName(i)}$${values.length + 1}` })),
  );
}

/** The settings a new cellar starts with: its places and currency, the extras off. */
export function newCellarPrefs(s: CellarSetup): AppPrefs {
  const homeOn = s.homeOn || !s.storeOn;
  return {
    ...DEFAULT_PREFS,
    storeOn: s.storeOn,
    storeName: s.storeName.trim() || "Wine store",
    homeOn,
    homeName: s.homeName.trim() || "Home",
    currency: s.currency,
    gstRate: s.currency === "SGD" ? DEFAULT_PREFS.gstRate : 0,
    defaultWhere: homeOn ? "Home" : "K Cellars",
    defaultNya: false,
    features: NO_FEATURES,
  };
}

/** Makes the workbook (a new name if one is already there) and returns it, ready to open. */
export async function createCellar(s: CellarSetup, path = config.newCellarPath): Promise<DriveItem> {
  const item = await createFile(path, blankCellar());
  await withSession(item.id, async (wb) => {
    await wb.addTable(config.tables.inventory, `A1:${colName(NEW_INVENTORY.length - 1)}2`, config.tables.inventory);
    await wb.addTable(config.tables.tastings, `A1:${colName(NEW_TASTED.length - 1)}2`, config.tables.tastings);
  });
  await savePrefs(item.id, newCellarPrefs(s));
  return item;
}

/** A sensible currency for this device's region. */
export function localCurrency(): string {
  const region = (navigator.language.split("-")[1] ?? "").toUpperCase();
  const byRegion: Record<string, string> = {
    SG: "SGD", US: "USD", GB: "GBP", AU: "AUD", NZ: "NZD", CA: "CAD", CH: "CHF", CN: "CNY", HK: "HKD", JP: "JPY", MY: "MYR",
  };
  const euro = ["AT", "BE", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK"];
  return byRegion[region] ?? (euro.includes(region) ? "EUR" : "SGD");
}
