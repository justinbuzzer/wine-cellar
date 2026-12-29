// The rules that work things out from the workbook: boxes, prices, scores, matching names.

import { beforeEach, describe, expect, it } from "vitest";
import { scoreGuess } from "../src/blindmodel";
import { alcoholPct, excelDate, toWine, vintage, type Tasting, type Wine } from "../src/data";
import type { Draft } from "../src/drafts";
import { findSameWine } from "../src/dupes";
import { planInvoice, type Invoice, type InvoiceLine } from "../src/invoicemodel";
import { findList, pullText } from "../src/lineupmodel";
import { excelSerial } from "../src/notesmodel";
import { logoFileName, logoKeyFromFileName, producerGroups } from "../src/producers";
import { storedPrice } from "../src/purchase";
import { freeOf, isDismissed, noteGroups, reservedByWine, trimChanges, type RsRow } from "../src/reservemodel";
import { offered, priceFromRule } from "../src/salelistmodel";
import { salesTotals, toSale } from "../src/salesmodel";
import { cellAddress, colIndex, colLetter, parseAddress } from "../src/sheet";
import { bottleFormat, bottleShape, learnedSize, roomyFor, shortOf, spaceOf, usedBySpot } from "../src/space";
import { changeSpots, DEFAULT_LAYOUT, formatSpots, layoutFromRows, layoutRows, looseSpots, normSpot, parseSpots, withLooseAdded, withLooseRemoved } from "../src/spots";

const wine = (o: Partial<Wine>): Wine => ({ ...toWine({}), wineId: "W1", producer: "Example", name: "Wine", vintage: 2015, kc: 0, home: 0, ...o, qty: (o.kc ?? 0) + (o.home ?? 0) });

describe("reading cells", () => {
  it("addresses", () => {
    expect([0, 25, 26, 701, 702].map(colLetter)).toEqual(["A", "Z", "AA", "ZZ", "AAA"]);
    expect([0, 25, 26, 701, 702].map((n) => colIndex(colLetter(n)))).toEqual([0, 25, 26, 701, 702]);
    expect(parseAddress("'Wines Tasted'!$A$1:$AF$2679")).toMatchObject({ sheet: "Wines Tasted", firstCol: 0, firstRow: 1, lastCol: 31, lastRow: 2679 });
    expect(cellAddress(31, 7)).toBe("AF7");
  });
  it("dates, vintages and alcohol", () => {
    for (const d of ["2026-12-28", "2024-02-29", "1999-01-01"]) expect(excelDate(excelSerial(d))).toBe(d);
    expect([vintage(2015), vintage("2015"), vintage(" nv "), vintage(null)]).toEqual([2015, 2015, "NV", null]);
    expect([alcoholPct(0.135), alcoholPct(13.5), alcoholPct(null)]).toEqual([13.5, 13.5, null]);
  });
  it("bottle counts come from the two places, whatever Qty says", () => {
    expect(toWine({ Qty: 99, "Qty K Cellars": "2", "Qty Home": 1 })).toMatchObject({ qty: 3, kc: 2, home: 1 });
    expect(toWine({ Qty: 4, "Qty K Cellars": null, "Qty Home": null }).qty).toBe(4);
  });
});

describe("boxes and racks", () => {
  it("reads lists as people type them", () => {
    expect(parseSpots("a2 (2), b3 x1", 4)).toEqual({ spots: [{ spot: "A2", n: 2 }, { spot: "B3", n: 1 }], unplaced: 1, over: 0 });
    expect(parseSpots("A2", 5).spots).toEqual([{ spot: "A2", n: 5 }]);
    expect(parseSpots("A2 (3), B1 (3)", 4)).toMatchObject({ spots: [{ spot: "A2", n: 3 }, { spot: "B1", n: 1 }], over: 2 });
    expect(["r3", "c-top", "overflow", "l04"].map(normSpot)).toEqual(["Rack 3", "C top", "Overflow", "L4"]);
  });
  it("takes from the box named, then the unplaced ones, then the fullest", () => {
    expect(changeSpots("A1 (2), B2 (1)", 4, 3, { from: "B2" })).toBe("A1 (2)");
    expect(changeSpots("A1 (2), B2 (1)", 4, 3)).toBe("A1 (2), B2 (1)");
    expect(changeSpots("A1 (2), B2 (1)", 3, 2)).toBe("A1 (1), B2 (1)");
    expect(changeSpots("A1", 2, 5, { to: "C1" })).toBe("A1 (2), C1 (3)");
  });
  it("writes what it reads back the same", () => {
    for (const [text, n] of [["A1", 3], ["A1 (2), B2 (1)", 3], ["Rack 2 (1)", 4], ["", 2]] as const) expect(formatSpots(parseSpots(text, n).spots, n)).toBe(text);
  });
  it("keeps the layout through the workbook", () => {
    const l = { ...DEFAULT_LAYOUT, kcCols: 5, kcRows: 6, kcRow1: "Bottom" as const, kcLoose: 6, looseGone: [2, 4], homeRacks: 9, rackSize: 8, colours: { A1: "green" as const }, sizes: { B2: 14.4 } };
    expect(layoutFromRows(layoutRows(l).map(([Setting, Value]) => ({ Setting, Value })))).toEqual(l);
  });
  it("reuses a thrown-away loose box's number, and keeps the others", () => {
    const l = withLooseRemoved({ ...DEFAULT_LAYOUT, kcLoose: 4, names: { L3: "Old name" } }, "L3");
    expect(looseSpots(l)).toEqual(["L1", "L2", "L4"]);
    expect(withLooseAdded(l)).toMatchObject({ spot: "L3", layout: { names: {} } });
    expect(looseSpots(withLooseRemoved(l, "L4"))).toEqual(["L1", "L2"]);
  });
  it("counts room by bottle shape and size", () => {
    expect(["Champagne", "Burgundy", "Mosel", "Bordeaux"].map((region) => bottleShape({ ...wine({}), region }))).toEqual(["champagne", "burgundy", "flute", "bordeaux"]);
    expect(["Wine Magnum", "Half bottle", "Wine"].map(bottleFormat)).toEqual([2, 0.6, 1]);
    const used = usedBySpot([wine({ region: "Champagne", kc: 6, kcSpots: "A1" }), wine({ wineId: "W2", kc: 9, kcSpots: "A1", status: "NYA" })], "K Cellars");
    expect(spaceOf({ ...DEFAULT_LAYOUT, boxSize: 14 }, used, "A1")).toMatchObject({ bottles: 6, free: 5, full: false });
    expect(learnedSize(used.get("A1")!)).toBe(8.4);
  });
  it("knows when bottles won't fit in a box, and which boxes would take them", () => {
    const l = { ...DEFAULT_LAYOUT, boxSize: 14, looseSize: 14 };
    const used = usedBySpot([
      wine({ kc: 12, kcSpots: "A1" }), wine({ wineId: "W2", kc: 20, kcSpots: "B1" }), wine({ wineId: "W3", kc: 9, kcSpots: "C1" }), wine({ wineId: "W4", kc: 2, kcSpots: "D1" }),
    ], "K Cellars");
    const three = [{ w: wine({ region: "Burgundy" }), n: 3 }];
    expect(shortOf(l, used, "A1", three)).toEqual({ fits: 1, of: 3, holds: 15.6 });
    expect(shortOf(l, used, "A1", [{ w: wine({}), n: 2 }])).toBeNull();
    expect(shortOf(l, used, "B1", three)).toMatchObject({ fits: 0, holds: 23.6 });
    // Set to hold that many, they fit, and it's full once they're in.
    expect(shortOf({ ...l, sizes: { A1: 15.6 } }, used, "A1", three)).toBeNull();
    // No size known, or nothing going in: nothing to say.
    expect(shortOf(l, used, "A top", three)).toBeNull();
    expect(shortOf(l, used, "B1", [])).toBeNull();
    expect(roomyFor(l, used, ["A1", "B1", "C1", "D1", "L1"], three)).toEqual(["D1", "C1"]);
    expect(roomyFor(l, used, ["A1", "B1", "C1", "D1", "L1"], three, ["D1"])).toEqual(["C1"]);
    expect(roomyFor(l, used, ["A1", "B1", "L1"], three)).toEqual(["L1"]);
  });
  it("lists where a sale list's bottles are, in walking order", () => {
    const needs = [
      { wine: wine({ kc: 3, home: 1, kcSpots: "B1 (2), L1 (1)", homeSpots: "Rack 2" }), bottles: 4 },
      { wine: wine({ wineId: "W2", name: "Other", kc: 1, kcSpots: "A9" }), bottles: 1 },
    ];
    expect(findList(needs).map((g) => [g.spot, g.items.reduce((n, i) => n + i.n, 0)])).toEqual([["A9", 1], ["B1", 2], ["L1", 1], ["Rack 2", 1]]);
    expect(pullText("Sale", findList(needs))).toContain("Rack 2: Example Wine 2015 ×1");
  });
});

describe("prices", () => {
  it("adds GST only when the price is before it", () => {
    expect([storedPrice("100", true, 9), storedPrice("$1,090.50", false), storedPrice("", true), storedPrice("abc", true)]).toEqual([109, 1090.5, null, null]);
  });
  it("prices from a rule, rounded", () => {
    expect(priceFromRule(83, 20, 5)).toBe(100);
    expect(priceFromRule(null, 20, 5)).toBeNull();
  });
  it("adds up sales, leaving out what isn't known", () => {
    const t = salesTotals([
      toSale({ SaleID: "S1", Bottles: 2, "Bought Price": 50, "Sale Price": 75 }),
      toSale({ SaleID: "S2", Bottles: 1, "Bought Price": null, "Sale Price": 40 }),
    ]);
    expect(t).toMatchObject({ bottles: 3, revenue: 190, cost: 100, gain: 50, unpricedBottles: 1 });
  });

  const line = (o: Partial<InvoiceLine>): InvoiceLine =>
    ({ producer: "Example", name: "Wine", vintage: "2015", quantity: 1, unitPrice: 100, lineTotal: 0, unsure: [], ...o }) as InvoiceLine;
  const invoice = (o: Partial<Invoice>): Invoice => ({ lines: [line({})], discount: 0, delivery: 0, total: 0, pricesIncludeGst: "yes", currency: "SGD", notes: "", ...o }) as Invoice;
  it("works out an invoice: GST, discount, delivery and total", () => {
    const p = planInvoice(invoice({ lines: [line({ quantity: 6, unitPrice: 100 })], discount: 60, delivery: 20, total: 610.4, pricesIncludeGst: "no" }), 9);
    expect(p.lines[0]).toMatchObject({ bottles: 6, price: "98.1", check: null });
    expect(p).toMatchObject({ expectedTotal: 610.4, totalMatches: true });
  });
  it("flags a line that doesn't add up, and another currency", () => {
    const p = planInvoice(invoice({ lines: [line({ quantity: 2, unitPrice: 100, lineTotal: 150 })], currency: "EUR" }), 9);
    expect(p.lines[0].check).toMatch(/isn't the line's 150/);
    expect(p.warnings[0]).toMatch(/EUR, not SGD/);
  });
});

describe("tastings", () => {
  const D = "2026-12-24";
  const n = (id: string, dateTasted: string | null, source: string | null, occasionId: string | null = null) => ({ tastingId: id, dateTasted, source, occasionId }) as Tasting;
  const draft = (id: string, dateTasted: string, source: string) => ({ draftId: id, note: n("", dateTasted, source) }) as Draft;
  const groups = (ns: Tasting[], ds: Draft[] = []) => noteGroups(ns, ds).map((g) => [g.date, g.notes.length + g.drafts.length, g.source]);

  it("suggests one from every wine that day, whatever its source", () => {
    expect(groups([n("1", D, "Home"), n("2", D, "Home"), n("3", D, "A bar")])).toEqual([[D, 3, ""]]);
    expect(groups([n("1", D, "Café")], [draft("D1", D, "cafe ")])).toEqual([[D, 2, "Café"]]);
    expect(groups([n("1", D, "A"), n("2", D, "B", "RT-1"), n("3", null, "A"), n("4", "2026", "A")])).toEqual([]);
  });
  it("doesn't suggest a day again once it's dismissed", () => {
    const [g] = noteGroups([n("1", D, "Home"), n("2", D, "Home")], []);
    expect([isDismissed(g, [D]), isDismissed(g, [`${D}|home`]), isDismissed(g, [])]).toEqual([true, true, false]);
  });

  const row = (rowId: string, tastingId: string, bottles: number, date: string | null): RsRow =>
    ({ rowId, tastingId, tasting: tastingId, date, note: "", wineId: "W1", producer: null, name: null, vintage: null, bottles, added: null, opened: 0, openIds: [], pour: null });
  it("counts what's held, and frees past tastings first", () => {
    const rows = [row("R1", "next", 2, "2026-07-01"), row("R2", "past", 1, "2026-01-01"), row("R3", "some day", 1, null)];
    expect(freeOf({ qty: 5 }, reservedByWine(rows).get("W1"))).toBe(1);
    expect(offered({ bottles: 6 }, { qty: 5 }, 4)).toBe(1);
    const c = trimChanges(rows, "W1", 1, undefined, "2026-06-15");
    expect(c.remove).toEqual(["R2", "R3"]);
    expect(c.set).toEqual([{ rowId: "R1", cells: { Bottles: 1 } }]);
  });

  it("marks blind guesses", () => {
    const w = { varietal: "80% Syrah, 20% Viognier", country: "France", region: "Rhône", location: "Côte-Rôtie", vintage: 2015 };
    const marks = (g: object) => scoreGuess({ grape: null, country: null, region: null, vintage: null, sure: null, ...g }, w).map((r) => r.mark);
    expect(marks({ grape: "Shiraz", country: "france", region: "cote rotie", vintage: "2016" })).toEqual(["right", "right", "right", "close"]);
    expect(marks({ grape: "Merlot", country: "Italy", region: "Tuscany", vintage: "2010" })).toEqual(["wrong", "wrong", "wrong", "wrong"]);
    expect(marks({})).toEqual(["none", "none", "none", "none"]);
  });
});

describe("matching names", () => {
  let cellar: Wine[];
  beforeEach(() => {
    cellar = [
      wine({ producer: "Château Exemple", name: "Château Exemple Grand Vin" }),
      wine({ wineId: "W2", producer: "Château Exemple", name: "Second", vintage: 2016 }),
      wine({ wineId: "W3", producer: "chateau exemple", name: "Third" }),
    ];
  });
  it("finds a wine you already have, but not another vintage", () => {
    expect(findSameWine(cellar, { producer: "CHATEAU EXEMPLE", name: "Grand Vin", vintage: "2015" })).toHaveLength(1);
    expect(findSameWine(cellar, { producer: "Château Exemple", name: "Grand Vin", vintage: 2016 })).toHaveLength(0);
  });
  it("keeps one entry per producer, spelled as in the cellar", () => {
    const g = producerGroups(cellar, [{ producer: "CHÂTEAU EXEMPLE" }, { producer: "Only Tasted" }]);
    expect(g.map((p) => [p.name, p.wines.length, p.notes])).toEqual([["Château Exemple", 3, 1], ["Only Tasted", 0, 1]]);
  });
  it("finds a producer's logo by its file name", () => {
    expect(logoKeyFromFileName(logoFileName("Château d'Exemple / Fils", "png"))).toBe("chateaudexemplefils");
    expect(logoKeyFromFileName("notes.txt")).toBeNull();
  });
});
