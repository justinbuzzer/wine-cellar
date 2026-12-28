// A made-up cellar: none of these producers, wines or people is real.

import { GB_COLUMNS } from "../src/groupbuymodel";
import { HISTORY_COLUMNS } from "../src/historymodel";
import { NEW_INVENTORY, NEW_LISTS, NEW_TASTED } from "../src/newcellar";
import { excelSerial } from "../src/notesmodel";
import { DEFAULT_PREFS, prefsRows } from "../src/prefs";
import { PURCHASE_COLUMNS } from "../src/purchasemodel";
import { RS_COLUMNS, TS_COLUMNS } from "../src/reservemodel";
import { SL_COLUMNS } from "../src/salelistmodel";
import { SALES_COLUMNS } from "../src/salesmodel";
import { DEFAULT_LAYOUT, layoutRows } from "../src/spots";
import { DRAFT_COLUMNS } from "../src/drafts";
import { config } from "../src/config";
import type { Cell } from "../src/data";
import { Book, OneDrive } from "./onedrive";

const QTY = "=[@[Qty K Cellars]]+[@[Qty Home]]";

/** The usual columns under their K Cellars names, and one the app knows nothing about. */
export const INVENTORY = [...NEW_INVENTORY.map((h) => (h === "Qty Store" ? "Qty K Cellars" : h === "Store Box" ? "K Cellars Box" : h)), "My Own Column"];

type Row = Record<string, Cell>;

const cellar: Row[] = [
  { WineID: "W0001", Producer: "Example Estate", Name: "Old Block Shiraz", Vintage: 2015, Type: "Red", Country: "Australia", Region: "South Australia", Location: "Barossa Valley", Varietal: "Shiraz", Blend: "Single Variety", "Alcohol %": 0.145, Price: 50, Source: "Corner Shop", "Year Purchased": 2019, "Qty K Cellars": 3, "Qty Home": 1, "K Cellars Box": "A1 (2), B2 (1)", "Home Rack": "Rack 1" },
  { WineID: "W0002", Producer: "Domaine Modèle", Name: "Les Essais", Vintage: 2018, Type: "Red", Country: "France", Region: "Burgundy", Location: "Volnay", Varietal: "Pinot Noir", Blend: "Single Variety", "Alcohol %": 0.13, Price: 80, "Qty K Cellars": 0, "Qty Home": 2, "K Cellars Box": "", "Home Rack": "Rack 2" },
  { WineID: "W0003", Producer: "Maison Fictive", Name: "Brut", Vintage: "NV", Type: "Sparkling", Country: "France", Region: "Champagne", Varietal: "Chardonnay, Pinot Noir", Blend: "Blend", "Alcohol %": 0.12, Price: 60, "Qty K Cellars": 6, "Qty Home": 0, "K Cellars Box": "L1", "Home Rack": "" },
  { WineID: "W0004", Producer: "Weingut Muster", Name: "Probe Riesling", Vintage: 2021, Type: "White", Country: "Germany", Region: "Mosel", Varietal: "Riesling", Blend: "Single Variety", Price: 30, Status: "NYA", "Qty K Cellars": 2, "Qty Home": 0 },
  { WineID: "W0005", Producer: "Bodega Ficticia", Name: "Reserva", Vintage: 2010, Type: "Red", Country: "Spain", Region: "Rioja", Varietal: "Tempranillo", Price: 40, "Qty K Cellars": 0, "Qty Home": 0 },
];
const wines = cellar.map((w): Row => ({ ...w, Qty: QTY, "My Own Column": `mine ${w.WineID}` }));

/** Some of a wine's columns, as other sheets repeat them. */
const copyOf = (id: string, headers: string[]): Row => {
  const w = wines.find((x) => x.WineID === id)!;
  return Object.fromEntries(headers.map((h) => [h, w[h] ?? ""]));
};
const wine = (id: string) => copyOf(id, ["WineID", "Producer", "Name", "Vintage"]);
const about = (id: string) => copyOf(id, ["WineID", "Producer", "Name", "Vintage", "Type", "Country", "Region", "Location", "Varietal", "Blend"]);
const day = excelSerial;

const tasted: Row[] = [
  { TastingID: "T00001", ...about("W0001"), Nose: "Blackberry, pepper", Taste: "Plum", Dryness: "Dry", Acid: "Medium", Tannin: "High", Body: "Full", Finish: "Long", Colour: "Deep ruby", Note: "Very good.", Score: 93, Source: "Home", "Date Tasted": day("2026-03-01"), "Year Tasted": 2026, "Age Tasted": 11, Tasting: "RT-2026-03-01-aaaa", Pour: 1, Blind: "Yes", "Guess Grape": "Syrah", "Guess Country": "France", "Guess Vintage": "2016" },
  { TastingID: "T00002", ...about("W0002"), Nose: "Cherry", Taste: "Red cherry", Note: "Good.", Score: 90, Source: "Home", "Date Tasted": day("2026-03-01"), "Year Tasted": 2026, Tasting: "RT-2026-03-01-aaaa", Pour: 2 },
  { TastingID: "T00003", ...about("W0005"), Nose: "Leather", Score: 88, "Date Tasted": day("2026-05-02"), "Year Tasted": 2026, Source: "Home" },
  { TastingID: "T00004", Producer: "Tasted Only", Name: "White", Vintage: 2020, Type: "White", Country: "Italy", Score: 85, "Date Tasted": day("2026-05-02"), "Year Tasted": 2026, Source: "A bar" },
];

export function madeUpCellar(): Book {
  const b = new Book();
  b.addTable("Inventory", INVENTORY, wines);
  b.addTable("Tasted", [...NEW_TASTED, "Tasting", "Pour"], tasted, "Wines Tasted");
  b.addTable("Opened", HISTORY_COLUMNS, [{ OpenID: "O00001", "Date Opened": day("2026-05-02"), ...wine("W0005"), Type: "Red", From: "Home", Price: 40, Occasion: "Dinner" }]);
  b.addTable("Sold", SALES_COLUMNS, [{ SaleID: "S00001", "Date Sold": day("2026-04-10"), ...wine("W0003"), Type: "Sparkling", From: "K Cellars", Bottles: 2, "Bought Price": 60, "Sale Price": 90, "Year Bought": 2020, Buyer: "Sam" }]);
  b.addTable("Purchases", PURCHASE_COLUMNS, [{ PurchaseID: "P00001", "Date Bought": day("2026-06-01"), ...wine("W0004"), Type: "White", Bottles: 2, Price: 30, Source: "Corner Shop", To: "K Cellars" }]);
  b.addTable("GroupBuys", GB_COLUMNS, [
    { RowID: "G00001", GroupID: "GB1", "Order Date": day("2026-06-01"), Merchant: "Corner Shop", Line: 1, ...wine("W0004"), Price: 30, Person: "Me", Bottles: 2, To: "K Cellars", "Group Name": "Summer whites" },
    { RowID: "G00002", GroupID: "GB1", "Order Date": day("2026-06-01"), Merchant: "Corner Shop", Line: 1, ...wine("W0004"), Price: 30, Person: "Alex", Bottles: 4, "Group Name": "Summer whites" },
  ]);
  b.addTable("SaleLists", SL_COLUMNS, [
    { RowID: "L00001", ListID: "SL1", "List Name": "June offer", ...wine("W0001"), Bottles: 2, "Asking Price": 70, Added: day("2026-06-02") },
    { RowID: "L00002", ListID: "SL1", "List Name": "June offer", ...wine("W0003"), Bottles: 3, "Asking Price": 85, Added: day("2026-06-02") },
  ]);
  b.addTable("Tastings", TS_COLUMNS, [
    { TastingID: "RT-2026-03-01-aaaa", Tasting: "Reds in March", Date: day("2026-03-01"), Where: "Home", Added: day("2026-02-20") },
    { TastingID: "RT-2026-07-01-bbbb", Tasting: "July dinner", Date: day("2026-07-01"), Where: "Alex's", Added: day("2026-06-10") },
  ]);
  b.addTable("Reserved", RS_COLUMNS, [
    { RowID: "R00001", TastingID: "RT-2026-07-01-bbbb", ...wine("W0001"), Bottles: 1, Added: day("2026-06-10"), Pour: 2 },
    { RowID: "R00002", TastingID: "RT-2026-07-01-bbbb", ...wine("W0003"), Bottles: 2, Added: day("2026-06-10"), Pour: 1 },
  ]);
  b.addTable("Drafts", DRAFT_COLUMNS, [
    { DraftID: "D0001", Saved: day("2026-06-14"), Name: "Blind #1", Type: "Red", Nose: "Cherry", "Date Tasted": day("2026-06-14"), "Year Tasted": 2026, Blind: "Yes", "Guess Grape": "Pinot Noir" },
  ]);
  const layout = { ...DEFAULT_LAYOUT, kcCols: 3, kcRows: 4, kcLoose: 2, homeRacks: 3 };
  const settings = [...layoutRows(layout), ...prefsRows({ ...DEFAULT_PREFS, storeOn: true, homeOn: true })];
  b.addTable("AppSettings", ["Setting", "Value"], settings.map(([Setting, Value]) => ({ Setting, Value })), "App Settings");
  for (const [name, values] of Object.entries(NEW_LISTS)) b.lists.set(name, values);
  return b;
}

/** A connected OneDrive holding the made-up cellar where the app looks for it. */
export function cellarInOneDrive() {
  const drive = new OneDrive().connect();
  const book = madeUpCellar();
  const file = drive.add(config.defaultWorkbookPath, undefined, book);
  return { drive, book, file };
}
