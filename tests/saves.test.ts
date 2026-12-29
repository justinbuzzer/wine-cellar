// Every kind of save, run by the app's real code against a made-up workbook.
// The two promises that matter most: only the cells that should change do, and
// Undo puts everything back exactly as it was.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fixBox, fixText, foundChoices, undoFixBox, type Fix, type Place } from "../src/boxfix";
import { config } from "../src/config";
import { CORRECTION_ID, removeBottles, undoRemove } from "../src/corrections";
import { headersOf, toTable, toWine, type Wine } from "../src/data";
import { addDraft, deleteDraft, updateDraft } from "../src/drafts";
import { addGroupBuy, arriveGroupBuyWines, changeGroupBuy } from "../src/groupbuys";
import { openBottle, undoOpen } from "../src/history";
import { addWine, adjustBottles, changeOrdered, markArrived, moveBottles, receiveBottles, repairBottleCounts, setComing, undoArrived, updateWine } from "../src/inventory";
import { openLineUp, undoLineUp } from "../src/lineup";
import { createCellar } from "../src/newcellar";
import { addTasting, updateTasting } from "../src/notes";
import { DEFAULT_PREFS } from "../src/prefs";
import { logPurchases, purchaseRow } from "../src/purchases";
import { changeReserves, restoreReserved, saveOccasion, trimReserved } from "../src/reserves";
import { changeSaleLists } from "../src/salelists";
import { sellBottles, undoSale } from "../src/sales";
import { saveLayout, savePrefs } from "../src/settings";
import { DEFAULT_LAYOUT, layoutFromRows } from "../src/spots";
import { applyPlan, undoStocktake } from "../src/stocktake";
import { buildPlan, keyOf, missingReasons, differences, newStocktake, planCame, type Stocktake } from "../src/stocktakemodel";
import { loadWorkbook } from "../src/store";
import { cellarInOneDrive } from "./cellar";
import { TODAY } from "./setup";

let { drive, book, file } = {} as ReturnType<typeof cellarInOneDrive>;
let before: ReturnType<typeof book.everything>;

beforeEach(() => {
  ({ drive, book, file } = cellarInOneDrive());
  before = book.everything();
});
afterEach(() => {
  expect(drive.openSessions, "every save closes its session").toBe(0);
});

const inv = (id: string) => book.row("Inventory", "WineID", id);
const others = (name: string, idHeader: string, id: string) => book.rows(name).filter((r) => r[idHeader] !== id);
const wines = (): Wine[] => toTable(book.values("Inventory")).rows.map(toWine);
const sale = { bottles: 2, date: TODAY, salePrice: 75, boughtPrice: 50, boughtYear: 2019, buyer: "Sam", notes: "" };

describe("opening a bottle", () => {
  it("takes one off its box, logs it, and touches nothing else", async () => {
    const r = await openBottle(file.id, "W0001", "K Cellars", { date: TODAY, occasion: "Dinner", spot: "B2" });
    expect(r.logError).toBeNull();
    // Out of B2, though A1 has more.
    expect(r.wine).toMatchObject({ qty: 3, kc: 2, home: 1, kcSpots: "A1" });
    expect(inv("W0001")).toMatchObject({ "Qty K Cellars": 2, "Qty Home": 1, Qty: 3, "K Cellars Box": "A1", "My Own Column": "mine W0001" });
    expect(book.row("Opened", "OpenID", "O00002")).toMatchObject({ WineID: "W0001", From: "K Cellars", Price: 50, Occasion: "Dinner" });
    expect(book.written.filter((c) => c.startsWith("Inventory!"))).toHaveLength(2);
    expect(others("Inventory", "WineID", "W0001")).toEqual(before.Inventory.filter((x) => x.WineID !== "W0001"));
  });

  it("is put back exactly by Undo", async () => {
    const r = await openBottle(file.id, "W0001", "K Cellars", { date: TODAY, occasion: "", spot: "A1" });
    await undoOpen(file.id, "W0001", "K Cellars", r.opening!.openId, "A1");
    expect(book.everything()).toEqual(before);
  });

  it("finds the right wine after the sheet was sorted in Excel", async () => {
    const g = book.grid("Inventory");
    g.splice(1, g.length - 1, ...g.slice(1).reverse());
    await openBottle(file.id, "W0002", "Home", { date: TODAY, occasion: "", spot: "Rack 2" });
    expect(inv("W0002")["Qty Home"]).toBe(1);
    expect(others("Inventory", "WineID", "W0002")).toEqual(before.Inventory.filter((x) => x.WineID !== "W0002").reverse());
  });

  it("refuses when there's none there, and writes nothing", async () => {
    await expect(openBottle(file.id, "W0002", "K Cellars", { date: TODAY, occasion: "" })).rejects.toThrow(/no bottles/);
    expect(book.written).toEqual([]);
  });

  it("refuses when the wine has gone from the sheet", async () => {
    await expect(openBottle(file.id, "W0999", "Home", { date: TODAY, occasion: "" })).rejects.toThrow(/no longer in the spreadsheet/);
    expect(book.written).toEqual([]);
  });

  it("uses the count in the workbook now, not the one that was on screen", async () => {
    await openBottle(file.id, "W0002", "Home", { date: TODAY, occasion: "" }); // meanwhile, another device
    const r = await openBottle(file.id, "W0002", "Home", { date: TODAY, occasion: "" });
    expect(r.wine.home).toBe(0);
  });
});

describe("when Microsoft is busy", () => {
  it("tries again, and saves once", async () => {
    drive.fail(/PATCH .*Inventory/, 429, 2);
    const r = await sellBottles(file.id, "W0003", "K Cellars", sale, "L1");
    expect(r.wine.kc).toBe(4);
    expect(book.rows("Sold")).toHaveLength(2);
  });

  it("never adds a row twice when the answer is lost: it says so instead", async () => {
    drive.fail(/POST .*tables\/Sold\/rows/, 504, 1, true);
    const r = await sellBottles(file.id, "W0003", "K Cellars", sale, "L1");
    expect(r.logError).toBeTruthy();
    expect(r.wine.kc).toBe(4);
    expect(book.rows("Sold")).toHaveLength(2);
  });

  it("gives up after three more tries, with the error", async () => {
    drive.fail(/GET .*tables\/Inventory/, 503, 99);
    await expect(sellBottles(file.id, "W0003", "K Cellars", sale)).rejects.toThrow();
    expect(drive.requests.filter((r) => /GET .*tables\/Inventory/.test(r))).toHaveLength(4);
    expect(book.written).toEqual([]);
  });
});

describe("selling", () => {
  it("takes the bottles off and records the sale", async () => {
    const r = await sellBottles(file.id, "W0003", "K Cellars", sale, "L1");
    expect(r.sale).toMatchObject({ saleId: "S00002", bottles: 2, salePrice: 75, boughtPrice: 50, boughtYear: 2019, buyer: "Sam", date: TODAY });
    expect(inv("W0003")).toMatchObject({ "Qty K Cellars": 4, "K Cellars Box": "L1" });
    await undoSale(file.id, "W0003", "K Cellars", 2, r.sale!.saleId, "L1");
    expect(book.everything()).toEqual(before);
  });

  it("makes the Sold sheet for the first sale, and keeps it when that sale is undone", async () => {
    book.removeTable("Sold");
    const r = await sellBottles(file.id, "W0003", "K Cellars", sale, "L1");
    expect(book.rows("Sold")).toHaveLength(1);
    expect(r.sale!.saleId).toBe("S00001");
    await undoSale(file.id, "W0003", "K Cellars", 2, "S00001", "L1");
    expect(book.has("Sold")).toBe(true);
    // The blank row left behind is used by the next sale.
    await sellBottles(file.id, "W0003", "K Cellars", sale, "L1");
    expect(book.rows("Sold")).toHaveLength(1);
  });

  it("works whatever order the columns are in", async () => {
    const g = book.grid("Inventory");
    g.forEach((r, i) => (g[i] = [...r].reverse()));
    await sellBottles(file.id, "W0003", "K Cellars", sale, "L1");
    expect(inv("W0003")).toMatchObject({ "Qty K Cellars": 4, Qty: 4, Producer: "Maison Fictive" });
  });
});

describe("moving, adding and arriving", () => {
  it("moves bottles between places and boxes without changing the total", async () => {
    const [w] = await moveBottles(file.id, [
      { wineId: "W0001", from: { loc: "K Cellars", spot: "A1" }, to: { loc: "Home", spot: "Rack 3" }, n: 2 },
      { wineId: "W0001", from: { loc: "K Cellars", spot: "B2" }, to: { loc: "K Cellars", spot: "C1" }, n: 1 },
    ]);
    expect(w).toMatchObject({ qty: 4, kc: 1, home: 3, kcSpots: "C1", homeSpots: "Rack 1 (1), Rack 3 (2)" });
  });

  it("won't move more than a box holds", async () => {
    await expect(moveBottles(file.id, [{ wineId: "W0001", from: { loc: "K Cellars", spot: "B2" }, to: { loc: "Home", spot: null }, n: 2 }])).rejects.toThrow(/Only 1 bottle/);
    expect(book.written).toEqual([]);
  });

  it("adds a wine with the next ID and a working Qty", async () => {
    const w = await addWine(file.id, { Producer: "New Example", Name: "Test Cuvée", Vintage: 2022, "Year Purchased": 2026 }, { kc: 2, home: 1 }, { kc: "A2" });
    expect(w).toMatchObject({ wineId: "W0006", qty: 3, kcSpots: "A2" });
    expect(inv("W0006")).toMatchObject({ Producer: "New Example", Qty: 3, "Qty K Cellars": 2, "Qty Home": 1, "Year Purchased": 2026 });
    expect(others("Inventory", "WineID", "W0006")).toEqual(before.Inventory);
  });

  it("adds bottles of a wine you have, keeping the year it was first bought", async () => {
    const wine = await receiveBottles(file.id, "W0001", "K Cellars", 6, { price: 55, yearPurchased: 2026, spot: "C4" });
    expect(wine).toMatchObject({ kc: 9, price: 55, yearPurchased: 2019, status: null, kcSpots: "A1 (2), B2 (1), C4 (6)" });
  });

  it("marks a wine arrived at home, and Undo sends it back", async () => {
    const was = wines().find((w) => w.wineId === "W0004")!;
    const w = await markArrived(file.id, "W0004", "Home", "Rack 3");
    expect(w).toMatchObject({ status: null, kc: 0, home: 2, homeSpots: "Rack 3" });
    await undoArrived(file.id, was);
    expect(book.everything()).toEqual(before);
  });

  it("puts bottles where you say they arrived, even if they were bought for the other place", async () => {
    await receiveBottles(file.id, "W0005", "Home", 3, { notYetArrived: true });
    expect(await markArrived(file.id, "W0005", "K Cellars", "C2")).toMatchObject({ status: null, kc: 3, home: 0, kcSpots: "C2" });
  });

  it("an edit changes only what was edited, never the counts", async () => {
    await updateWine(file.id, "W0001", { Name: "Old Block Shiraz", Remarks: "Decant", Qty: 99, "Qty Home": 99, WineID: "W9999" });
    expect(book.written).toHaveLength(1);
    expect(inv("W0001")).toEqual({ ...before.Inventory[0], Remarks: "Decant" });
  });

  it("never lets a count go below nothing", async () => {
    await expect(adjustBottles(file.id, "W0001", { Home: -2 })).rejects.toThrow(/only 1 bottle at Home/);
    expect(book.written).toEqual([]);
  });

  it("repairs counts typed as text", async () => {
    const g = book.grid("Inventory");
    g[1][headersOf(g[0]).indexOf("Qty Home")] = "1";
    const r = await repairBottleCounts(file.id);
    expect(r).toEqual({ repaired: 1, remaining: [] });
    expect(book.everything()).toEqual(before);
  });
});

describe("bottles on the way", () => {
  /** Everything but the column added the first time it's needed. */
  const withoutWay = () => {
    const all = book.everything();
    return { ...all, Inventory: all.Inventory.map(({ "On the Way": _, ...r }) => r) };
  };

  it("more of a wine you have don't count as here until they arrive", async () => {
    const w = await receiveBottles(file.id, "W0001", "K Cellars", 6, { price: 55, notYetArrived: true, yearPurchased: 2026, spot: "C4" });
    expect(w).toMatchObject({ qty: 4, kc: 3, home: 1, coming: 6, status: null, price: 55, kcSpots: "A1 (2), B2 (1)" });
    expect(inv("W0001")).toMatchObject({ Qty: 4, "On the Way": 6 });
    expect(await receiveBottles(file.id, "W0001", "K Cellars", 2, { notYetArrived: true })).toMatchObject({ kc: 3, coming: 8 });
    expect(await markArrived(file.id, "W0001", "K Cellars", "C4")).toMatchObject({ kc: 11, home: 1, coming: 0, kcSpots: "A1 (2), B2 (1), C4 (8)" });
  });

  it("a wine you've none of is on order as a whole, as before", async () => {
    expect(await receiveBottles(file.id, "W0005", "K Cellars", 3, { notYetArrived: true })).toMatchObject({ status: "NYA", kc: 3, coming: 0 });
    expect(await receiveBottles(file.id, "W0005", "K Cellars", 2, { notYetArrived: true })).toMatchObject({ status: "NYA", kc: 5, coming: 0 });
    expect(book.rows("Inventory")[0]).not.toHaveProperty("On the Way");
  });

  it("bottles in hand don't join the ones still on order", async () => {
    const w = await receiveBottles(file.id, "W0004", "Home", 1, { spot: "Rack 3" });
    expect(w).toMatchObject({ status: null, qty: 1, kc: 0, home: 1, homeSpots: "Rack 3", coming: 2 });
  });

  it("takes part of an order, leaves the rest on the way, and Undo puts it back", async () => {
    const was = wines().find((w) => w.wineId === "W0004")!;
    expect(await markArrived(file.id, "W0004", "K Cellars", "C1", 1)).toMatchObject({ status: null, qty: 1, kc: 1, kcSpots: "C1", coming: 1 });
    expect(others("Inventory", "WineID", "W0004").map(({ "On the Way": _, ...r }) => r)).toEqual(before.Inventory.filter((r) => r.WineID !== "W0004"));
    await undoArrived(file.id, was);
    expect(withoutWay()).toEqual(before);
    expect(wines().find((w) => w.wineId === "W0004")).toEqual(was);
  });

  it("the rest can go to the other place later", async () => {
    await markArrived(file.id, "W0004", "K Cellars", "C1", 1);
    expect(await markArrived(file.id, "W0004", "Home", "Rack 1")).toMatchObject({ qty: 2, kc: 1, home: 1, kcSpots: "C1", homeSpots: "Rack 1", coming: 0 });
  });

  it("never takes in more than are on the way", async () => {
    await expect(markArrived(file.id, "W0004", "Home", null, 3)).rejects.toThrow(/Only 2 bottles are on the way/);
    await expect(markArrived(file.id, "W0001", "Home", null, 1)).rejects.toThrow(/Only 0 bottles/);
    expect(book.written).toEqual([]);
  });

  it("opening, selling and moving leave them alone", async () => {
    await receiveBottles(file.id, "W0002", "K Cellars", 6, { notYetArrived: true });
    await openBottle(file.id, "W0002", "Home", { date: TODAY, occasion: "" });
    await sellBottles(file.id, "W0002", "Home", { ...sale, bottles: 1 });
    expect(wines().find((w) => w.wineId === "W0002")).toMatchObject({ qty: 0, coming: 6 });
    await expect(moveBottles(file.id, [{ wineId: "W0002", from: { loc: "K Cellars", spot: null }, to: { loc: "Home", spot: null }, n: 1 }])).rejects.toThrow(/Only 0/);
  });

  it("follows a change to an order that hasn't arrived", async () => {
    await receiveBottles(file.id, "W0001", "K Cellars", 3, { notYetArrived: true });
    expect(await changeOrdered(file.id, "W0001", "K Cellars", 2)).toMatchObject({ kc: 3, coming: 5 });
    expect(await changeOrdered(file.id, "W0001", "K Cellars", -4)).toMatchObject({ kc: 3, coming: 1 });
    // An order from before this was kept apart: the rest was already counted as here.
    expect(await changeOrdered(file.id, "W0001", "K Cellars", -2)).toMatchObject({ kc: 2, coming: 0 });
    expect(await changeOrdered(file.id, "W0004", "K Cellars", -1)).toMatchObject({ status: "NYA", kc: 1 });
  });

  it("can be corrected when an order comes up short", async () => {
    await receiveBottles(file.id, "W0001", "K Cellars", 3, { notYetArrived: true });
    expect(await setComing(file.id, "W0001", 0)).toMatchObject({ qty: 4, coming: 0 });
    expect(inv("W0001")["On the Way"]).toBe("");
  });

  it("isn't changed by editing a wine", async () => {
    await receiveBottles(file.id, "W0001", "K Cellars", 3, { notYetArrived: true });
    expect(await updateWine(file.id, "W0001", { Price: 99, "On the Way": 0 })).toMatchObject({ price: 99, coming: 3 });
  });
});

describe("a box that doesn't hold what's listed", () => {
  const A1: Place = { loc: "K Cellars", spot: "A1" };
  const L1: Place = { loc: "K Cellars", spot: "L1" };

  it("a bottle that can't be found stays counted, in no box", async () => {
    const fixes: Fix[] = [{ wineId: "W0001", n: 1, what: "lost" }];
    const r = await fixBox(file.id, A1, fixes);
    expect(r.wines[0]).toMatchObject({ qty: 4, kc: 3, home: 1, kcSpots: "A1 (1), B2 (1)" });
    expect(book.written).toHaveLength(1); // the box list, nothing else
    expect(fixText(A1, fixes)).toBe("1 not placed now, but still in your count");
    await undoFixBox(file.id, A1, fixes, r);
    expect(book.everything()).toEqual(before);
  });

  it("saves a whole box in one go, and undoes all of it", async () => {
    const fixes: Fix[] = [
      { wineId: "W0003", n: 2, what: "opened" },
      { wineId: "W0001", n: 1, what: "from", from: { loc: "K Cellars", spot: "A1" } },
      { wineId: "W0002", n: 1, what: "from", from: { loc: "Home", spot: "Rack 2" } },
      { wineId: "W0005", n: 1, what: "extra" },
    ];
    const r = await fixBox(file.id, L1, fixes);
    expect(r.logError).toBeNull();
    expect(inv("W0003")).toMatchObject({ "Qty K Cellars": 4, "K Cellars Box": "L1" });
    expect(inv("W0001")).toMatchObject({ "Qty K Cellars": 3, "Qty Home": 1, "K Cellars Box": "A1 (1), B2 (1), L1 (1)", "Home Rack": "Rack 1" });
    expect(inv("W0002")).toMatchObject({ "Qty K Cellars": 1, "Qty Home": 1, "K Cellars Box": "L1", "Home Rack": "Rack 2" });
    expect(inv("W0005")).toMatchObject({ "Qty K Cellars": 1, Qty: 1, "K Cellars Box": "L1" });
    expect(book.rows("Opened").slice(1).map((o) => [o.OpenID, o.WineID, o.From])).toEqual([["O00002", "W0003", "K Cellars"], ["O00003", "W0003", "K Cellars"]]);
    expect(fixText(L1, fixes)).toBe("2 opened today; 1 moved here from A1; 1 moved here from Home · Rack 2; 1 added to your count");
    await undoFixBox(file.id, L1, fixes, r);
    expect(book.everything()).toEqual(before);
  });

  it("records what was broken or given away, with the counts before and after", async () => {
    const fixes: Fix[] = [{ wineId: "W0003", n: 2, what: "removed", reason: "gift", note: "Alex" }, { wineId: "W0001", n: 1, what: "from", from: { loc: "K Cellars", spot: "B2" } }];
    const r = await fixBox(file.id, L1, fixes);
    expect(book.rows("Stocktake")).toEqual([expect.objectContaining({ StocktakeID: CORRECTION_ID, WineID: "W0003", Before: 6, After: 4, Change: -2, Reason: "Gave away: Alex" })]);
    await undoFixBox(file.id, L1, fixes, r);
    expect(inv("W0003")).toMatchObject({ "Qty K Cellars": 6, "K Cellars Box": "L1" });
    expect(book.rows("Stocktake")[0].WineID).toBe("");
  });

  it("writes nothing if any bottle isn't where it was", async () => {
    await expect(fixBox(file.id, L1, [{ wineId: "W0003", n: 1, what: "lost" }, { wineId: "W0001", n: 2, what: "from", from: { loc: "K Cellars", spot: "B2" } }])).rejects.toThrow(/Only 1 bottle/);
    expect(book.written).toEqual([]);
  });

  it("asks where a found bottle came from, adding to the count last", async () => {
    const keys = (id: string, at: Place, n = 1) => foundChoices(wines().find((w) => w.wineId === id)!, at, n).map((x) => x.label);
    expect(keys("W0001", L1)).toEqual(["From A1", "From B2", "From Home · Rack 1", "Extra bottle"]);
    expect(keys("W0001", L1, 2)).toEqual(["From A1", "Extra bottle"]);
    expect(keys("W0004", L1)).toEqual(["Arrived"]);
    expect(keys("W0005", L1)).toEqual(["Extra bottle"]);
    await fixBox(file.id, A1, [{ wineId: "W0001", n: 1, what: "lost" }]);
    await receiveBottles(file.id, "W0001", "K Cellars", 1, { notYetArrived: true });
    // One that couldn't be found has most likely turned up.
    expect(keys("W0001", L1)).toEqual(["Was not placed", "Arrived", "From A1", "From B2", "From Home · Rack 1", "Extra bottle"]);
  });
});

describe("removing bottles added by mistake", () => {
  it("takes them off the purchase too, and Undo restores both", async () => {
    const [purchase] = (await loadWorkbook(file as never)).purchases;
    const what = { loc: "K Cellars" as const, n: 1, spot: null };
    const r = await removeBottles(file.id, "W0004", { ...what, reason: "mistake", note: "", purchase });
    expect(r.logError).toBeNull();
    expect(book.rows("Stocktake")[0]).toMatchObject({ StocktakeID: CORRECTION_ID, WineID: "W0004", Before: 2, After: 1, Change: -1 });
    expect(r.purchases!.reduce((n, p) => n + p.bottles, 0)).toBe(1);
    await undoRemove(file.id, "W0004", what, r);
    expect(book.everything()).toEqual({ ...before, Stocktake: [expect.objectContaining({ AdjustID: "", WineID: "" })] });
  });
});

describe("notes and drafts", () => {
  it("adds a note with the next ID and works out its age", async () => {
    const t = await addTasting(file.id, { WineID: "W0002", Name: "Les Essais", Vintage: 2018, "Year Tasted": 2026, Score: 91, Nose: "Cherry" });
    expect(t).toMatchObject({ tastingId: "T00005", score: 91, ageTasted: 8 });
    expect(book.row("Tasted", "TastingID", "T00005")).toMatchObject({ "Age Tasted": 8, Nose: "Cherry" });
    expect(others("Tasted", "TastingID", "T00005")).toEqual(before.Tasted);
  });

  it("changes one note only", async () => {
    await updateTasting(file.id, "T00002", { Score: 92, Nose: "Cherry" });
    expect(book.written).toHaveLength(1);
    expect(others("Tasted", "TastingID", "T00002")).toEqual(before.Tasted.filter((t) => t.TastingID !== "T00002"));
  });

  it("saves, changes and deletes drafts without touching finished notes", async () => {
    const d = await addDraft(file.id, { Name: "Something", Nose: "Lime" });
    expect(d.draftId).toBe("D0002");
    expect((await updateDraft(file.id, "D0002", { Name: "Something", Nose: "Lime, slate" })).note.nose).toBe("Lime, slate");
    await deleteDraft(file.id, "D0002");
    expect(book.everything()).toEqual(before);
  });
});

describe("purchases, Group Buys and sale lists", () => {
  it("logs purchases with consecutive IDs", async () => {
    const [a, b] = wines();
    const all = await logPurchases(file.id, [a, b].map((w) => purchaseRow(w, { date: TODAY, bottles: 3, price: 20 })));
    expect(all.map((p) => p.purchaseId)).toEqual(["P00001", "P00002", "P00003"]);
    expect(all[2]).toMatchObject({ wineId: "W0002", bottles: 3, date: TODAY });
  });

  it("ticks everyone's share as arrived with yours", async () => {
    const all = [{ wineId: "W0004", n: 2, left: 0 }];
    const rows = await arriveGroupBuyWines(file.id, all);
    expect(rows!.map((r) => r.arrived)).toEqual([true, true]);
    expect(await arriveGroupBuyWines(file.id, all)).toBeNull();
  });

  it("ticks a Group Buy only once your whole share of it is here", async () => {
    expect(await arriveGroupBuyWines(file.id, [{ wineId: "W0004", n: 1, left: 1 }])).toBeNull();
    const again = { ...book.row("GroupBuys", "RowID", "G00001"), GroupID: "GB2", Bottles: 3, "Order Date": Number(book.row("GroupBuys", "RowID", "G00001")["Order Date"]) + 30 };
    await addGroupBuy(file.id, [again]);
    const rows = await arriveGroupBuyWines(file.id, [{ wineId: "W0004", n: 2, left: 3 }]);
    expect(rows!.map((r) => [r.groupId, r.arrived])).toEqual([["GB1", true], ["GB1", true], ["GB2", false]]);
  });

  it("adds, changes and removes Group Buy rows", async () => {
    await addGroupBuy(file.id, [{ GroupID: "GB2", Line: 1, Person: "Kim", Bottles: 1, Name: "Something" }]);
    const rows = await changeGroupBuy(file.id, { set: [{ rowId: "G00002", cells: { Paid: "Yes" } }], remove: ["G00003"] });
    expect(rows.map((r) => [r.rowId, r.person, r.paid])).toEqual([["G00001", "Me", false], ["G00002", "Alex", true]]);
  });

  it("changes a sale list, and keeps the sheet when the last wine goes", async () => {
    let rows = await changeSaleLists(file.id, { set: [{ rowId: "L00001", cells: { "Asking Price": 75 } }], add: [{ ListID: "SL1", "List Name": "June offer", WineID: "W0002", Bottles: 1 }] });
    expect(rows.map((r) => [r.rowId, r.asking])).toEqual([["L00001", 75], ["L00002", 85], ["L00003", null]]);
    rows = await changeSaleLists(file.id, { remove: rows.map((r) => r.rowId) });
    expect(rows).toEqual([]);
    expect(book.has("SaleLists")).toBe(true);
  });
});

describe("tastings", () => {
  it("opens a whole line-up, and Undo puts every bottle back", async () => {
    const pours = [
      { wineId: "W0001", tastingId: "RT-2026-07-01-bbbb", from: "K Cellars" as const, spot: "A1", n: 1 },
      { wineId: "W0003", tastingId: "RT-2026-07-01-bbbb", from: "K Cellars" as const, spot: "L1", n: 2 },
    ];
    const r = await openLineUp(file.id, pours, TODAY, "July dinner");
    expect(r.logError).toBeNull();
    expect(r.openings.map((o) => o.openId)).toEqual(["O00002", "O00003", "O00004"]);
    expect(r.rows!.map((x) => [x.wineId, x.bottles, x.opened])).toEqual([["W0001", 0, 1], ["W0003", 0, 2]]);
    await undoLineUp(file.id, r);
    expect(book.everything()).toEqual(before);
  });

  it("opens nothing if any bottle of the line-up isn't there", async () => {
    const pours = [
      { wineId: "W0001", tastingId: "RT-2026-07-01-bbbb", from: "K Cellars" as const, spot: null, n: 1 },
      { wineId: "W0002", tastingId: "RT-2026-07-01-bbbb", from: "K Cellars" as const, spot: null, n: 1 },
    ];
    await expect(openLineUp(file.id, pours, TODAY, "")).rejects.toThrow(/Only 0 bottles/);
    expect(book.written).toEqual([]);
  });

  it("makes a tasting, puts notes on it, and takes both away again", async () => {
    const header = { id: "RT-new", name: "Spanish night", date: TODAY, where: "Home" };
    const made = await saveOccasion(file.id, { header, link: { notes: ["T00003"], drafts: ["D0001"], to: "RT-new" } });
    expect(made.events.map((e) => e.name)).toContain("Spanish night");
    expect(made.notes[0].occasionId).toBe("RT-new");
    await saveOccasion(file.id, { link: { notes: ["T00003"], drafts: ["D0001"], to: "" }, drop: "RT-new" });
    expect(book.everything()).toEqual(before);
  });

  it("holds fewer bottles when there are fewer, and puts them back", async () => {
    const { rows, cuts } = await trimReserved(file.id, [{ wineId: "W0003", keep: 1 }]);
    expect(rows.find((r) => r.wineId === "W0003")!.bottles).toBe(1);
    await restoreReserved(file.id, cuts);
    expect(book.everything()).toEqual(before);
  });

  it("reserves another wine", async () => {
    const rows = await changeReserves(file.id, { add: [{ TastingID: "RT-2026-07-01-bbbb", WineID: "W0002", Bottles: 1 }] });
    expect(rows.map((r) => r.rowId)).toEqual(["R00001", "R00002", "R00003"]);
  });
});

describe("a stocktake", () => {
  /** Counted at K Cellars: one W0001 drunk, one W0003 sold, one extra W0002 found. */
  function counted(): Stocktake {
    const st = newStocktake(new Date());
    const entry = (n: number, expected: number) => ({ counted: n, expected, at: Date.now() });
    st.counts = {
      [keyOf("K Cellars", "W0001")]: entry(2, 3),
      [keyOf("K Cellars", "W0002")]: entry(1, 0),
      [keyOf("K Cellars", "W0003")]: entry(5, 6),
    } as unknown as Stocktake["counts"];
    st.choices = {
      [keyOf("K Cellars", "W0001")]: { reason: "drunk" },
      [keyOf("K Cellars", "W0002")]: { reason: "bought" },
      [keyOf("K Cellars", "W0003")]: { reason: "sold", price: "95" },
    } as unknown as Stocktake["choices"];
    return st;
  }

  it("writes the counts, the drunk bottle and the sale, then undoes all of it", async () => {
    const st = counted();
    const r = await applyPlan(file.id, st, buildPlan(st, wines(), TODAY), () => {});
    expect(r).toEqual({ changed: 3, skipped: [] });
    expect(["W0001", "W0002", "W0003"].map((id) => inv(id)["Qty K Cellars"])).toEqual([2, 1, 5]);
    expect(book.rows("Opened")).toHaveLength(2);
    expect(book.rows("Sold")[1]).toMatchObject({ WineID: "W0003", Bottles: 1, "Sale Price": 95 });
    await undoStocktake(file.id, st.id);
    const { Stocktake: log, ...rest } = book.everything();
    // The log doesn't say which box a bottle was in, so these come back as "not placed".
    expect(wines().map((w) => w.kcSpots).filter(Boolean)).toEqual(["A1 (1), B2 (1)", "L1 (5)"]);
    const noBoxes = (all: typeof rest) => ({ ...all, Inventory: all.Inventory.map((r) => ({ ...r, "K Cellars Box": "" })) });
    expect(noBoxes(rest)).toEqual(noBoxes(before));
    expect(log).toHaveLength(1); // the sheet stays, with one blank row
  });

  const found = (counts: [string, number, number][]): Stocktake => {
    const st = newStocktake(new Date());
    st.counts = Object.fromEntries(counts.map(([k, counted, expected]) => [k, { counted, expected, at: Date.now() }])) as unknown as Stocktake["counts"];
    return st;
  };
  const wineNow = (id: string) => wines().find((w) => w.wineId === id);

  it("extra bottles of a wine on the way have arrived: no reason to choose, and undone the same way", async () => {
    await receiveBottles(file.id, "W0001", "K Cellars", 6, { notYetArrived: true });
    const st = found([[keyOf("K Cellars", "W0001"), 7, 3]]);
    expect(missingReasons(st, differences(st, wines()).diffs)).toEqual([]);
    const plan = buildPlan(st, wines(), TODAY);
    expect(planCame(plan)).toEqual([{ wineId: "W0001", n: 4, left: 2 }]);
    await applyPlan(file.id, st, plan, () => {});
    await applyPlan(file.id, st, plan, () => {}); // tried again: nothing twice
    expect(wineNow("W0001")).toMatchObject({ kc: 7, coming: 2, status: null });
    await undoStocktake(file.id, st.id);
    expect(wineNow("W0001")).toMatchObject({ kc: 3, coming: 6, status: null });
  });

  it("an order found in part leaves the rest on the way", async () => {
    const st = found([[keyOf("K Cellars", "W0004"), 1, 2]]);
    expect(missingReasons(st, differences(st, wines()).diffs)).toEqual([]);
    const plan = buildPlan(st, wines(), TODAY);
    expect(planCame(plan)).toEqual([{ wineId: "W0004", n: 1, left: 1 }]);
    await applyPlan(file.id, st, plan, () => {});
    expect(wineNow("W0004")).toMatchObject({ kc: 1, coming: 1, status: null });
    await undoStocktake(file.id, st.id);
    expect(wineNow("W0004")).toMatchObject({ kc: 2, coming: 0, status: "NYA" });
  });

  it("an order bought for one place and found at the other isn't counted twice", async () => {
    const st = found([[keyOf("K Cellars", "W0004"), 0, 2], [keyOf("Home", "W0004"), 2, 0]]);
    await applyPlan(file.id, st, buildPlan(st, wines(), TODAY), () => {});
    expect(wineNow("W0004")).toMatchObject({ qty: 2, kc: 0, home: 2, coming: 0, status: null });
  });

  it("can be tried again after the connection drops, and writes nothing twice", async () => {
    const st = counted();
    const plan = buildPlan(st, wines(), TODAY);
    drive.fail(/POST .*tables\/Opened\/rows/, 500);
    await expect(applyPlan(file.id, st, plan, () => {})).rejects.toThrow();
    await applyPlan(file.id, st, plan, () => {});
    expect(book.rows("Stocktake")).toHaveLength(3);
    expect(book.rows("Opened")).toHaveLength(2);
    expect(book.rows("Sold")).toHaveLength(2);
    expect(["W0001", "W0002", "W0003"].map((id) => inv(id)["Qty K Cellars"])).toEqual([2, 1, 5]);
  });

  it("leaves a count alone if it changed after the review", async () => {
    const st = counted();
    const plan = buildPlan(st, wines(), TODAY);
    await openBottle(file.id, "W0001", "K Cellars", { date: TODAY, occasion: "" });
    await openBottle(file.id, "W0001", "K Cellars", { date: TODAY, occasion: "" });
    const r = await applyPlan(file.id, st, plan, () => {});
    expect(r.skipped).toHaveLength(1);
    expect(inv("W0001")["Qty K Cellars"]).toBe(1);
  });
});

describe("settings and new cellars", () => {
  it("changes settings in place and adds new ones", async () => {
    const rows = book.rows("AppSettings").length;
    await savePrefs(file.id, { ...DEFAULT_PREFS, homeName: "The flat" });
    await saveLayout(file.id, { ...DEFAULT_LAYOUT, kcCols: 5, kcRows: 4 });
    expect(book.rows("AppSettings")).toHaveLength(rows);
    expect(layoutFromRows(book.rows("AppSettings"))).toMatchObject({ kcCols: 5, kcRows: 4 });
    expect(book.row("AppSettings", "Setting", "Home name").Value).toBe("The flat");
  });

  it("reads the whole made-up cellar", async () => {
    const d = await loadWorkbook(file as never);
    expect([d.wines, d.tastings, d.history, d.sales, d.purchases, d.groupBuys, d.saleLists, d.reserved, d.events, d.drafts].map((x) => x!.length)).toEqual([5, 4, 1, 1, 1, 2, 2, 2, 2, 1]);
    expect(d.qtyIssues).toEqual([]);
    expect(d.invSchema.missing).toEqual([]);
    expect(d.tasSchema.missing).toEqual([]);
    expect(d.reserved[0].tasting).toBe("July dinner");
  });

  it("starts a new cellar beside an old one, never over it", async () => {
    drive.add(config.newCellarPath);
    // Excel would open the new file; here it's given an empty workbook to fill in.
    const { Book } = await import("./onedrive");
    const { NEW_INVENTORY, NEW_TASTED, NEW_LISTS } = await import("../src/newcellar");
    const add = drive.add.bind(drive);
    const fresh = new Book();
    fresh.sheets.set("Inventory", [[...NEW_INVENTORY]]).set("Tasted", [[...NEW_TASTED]]);
    for (const [k, v] of Object.entries(NEW_LISTS)) fresh.lists.set(k, v);
    drive.add = (path, content) => add(path, content, fresh);
    const item = await createCellar({ storeOn: true, storeName: "Shed", homeOn: true, homeName: "Home", currency: "AUD" });
    expect(item.name).toBe("Wine Cellar TEST 1.xlsx");
    const d = await loadWorkbook(item);
    expect(d).toMatchObject({ wines: [], tastings: [], neutralCols: true });
    expect(d.prefs).toMatchObject({ storeName: "Shed", currency: "AUD", gstRate: 0 });
    const w = await addWine(item.id, { Producer: "First Example", Name: "Wine" }, { kc: 1, home: 0 });
    expect(w).toMatchObject({ wineId: "W0001", qty: 1 });
  });
});
