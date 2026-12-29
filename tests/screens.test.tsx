// Opens every screen with the made-up cellar, and checks each one draws, without the
// crash card and without writing anything. Then a few whole jobs, tapped as you would.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../src/App";
import { backUp } from "../src/backups";
import { config } from "../src/config";
import { CrashGuard, crashReport } from "../src/crash";
import { receiveBottles } from "../src/inventory";
import { saveLayout } from "../src/settings";
import { DEFAULT_LAYOUT } from "../src/spots";
import { msal } from "../src/auth";
import { cellarInOneDrive, madeUpCellar } from "./cellar";

let { drive, book, file } = {} as ReturnType<typeof cellarInOneDrive>;
let root: Root;
let box: HTMLElement;

const text = () => box.textContent ?? "";
/** Waits for something to be so, letting React draw between looks. */
async function until(check: () => unknown): Promise<void> {
  const end = performance.now() + 4000;
  for (;;) {
    await act(() => new Promise((r) => setTimeout(r, 5)));
    try {
      check();
      return;
    } catch (e) {
      if (performance.now() > end) throw e;
    }
  }
}
const button = (label: string | RegExp): HTMLElement => {
  const found = [...box.querySelectorAll<HTMLElement>("button, a, summary, [role=button]")].find((b) => {
    const name = (b.getAttribute("aria-label") ?? b.textContent ?? "").trim();
    return typeof label === "string" ? name === label : label.test(name);
  });
  if (!found) throw new Error(`No button "${label}" on: ${text().slice(0, 400)}`);
  return found;
};
const tap = (label: string | RegExp) => act(async () => button(label).click());
const open = (route: string) =>
  act(async () => {
    window.location.hash = `#/${route}`;
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
/** Types into a box, or picks from a list, as React sees it. */
const enter = (el: HTMLInputElement | HTMLSelectElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
/** Picks from the list of boxes ("" none yet, "Not placed", "A1"…). */
const pickBox = (label: string) => {
  const list = [...box.querySelectorAll<HTMLSelectElement>(".spot-select select")].pop()!;
  return enter(list, [...list.options].find((o) => o.textContent!.split(" · ")[0] === label)!.value);
};
/** The made-up cellar with small boxes: A1 has space for one more. */
const smallBoxes = () => saveLayout(file.id, { ...DEFAULT_LAYOUT, kcCols: 3, kcRows: 4, kcLoose: 2, homeRacks: 3, boxSize: 4, looseSize: 12 });
async function start(route = "cellar") {
  window.location.hash = `#/${route}`;
  await act(async () => root.render(<CrashGuard><App account={msal.getActiveAccount()} /></CrashGuard>));
  await until(() => expect(box.querySelector(".sync-dot")?.textContent).toBe("Saved"));
  await until(() => expect(box.querySelector(".banner.test")).toBeTruthy());
}

beforeEach(() => {
  ({ drive, book, file } = cellarInOneDrive());
  // Nothing due, so nothing is written unless a test does it.
  localStorage.setItem("wine-cellar.lastBackup.file-1", String(Date.now()));
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
});

const SCREENS: [route: string, shows: RegExp][] = [
  ["cellar", /Old Block Shiraz/],
  ["wine/W0001", /Old Block Shiraz.*2015/s],
  ["wine/W0004", /Probe Riesling/],
  ["edit/W0001", /Producer/],
  ["add", /Producer/],
  ["purchase", /purchase/i],
  ["purchase/wine/W0002", /Les Essais/],
  ["purchase/group", /Group Buy/],
  ["arrivals", /Probe Riesling/],
  ["open", /open/i],
  ["open/W0001", /Old Block Shiraz/],
  ["sell", /sell/i],
  ["sell/W0003/wine", /Brut/],
  ["storage", /A1/],
  ["storage/kc/A1", /Old Block Shiraz/],
  ["storage/kc/A1/count", /All 2 here/],
  ["storage/kc/C4/count", /Empty/],
  ["storage/home", /Rack 1/],
  ["stocktake", /stocktake/i],
  ["notes", /Old Block Shiraz/],
  ["note/T00001", /Blackberry/],
  ["note/T00001/edit", /Nose/],
  ["note/T00001/compare", /Shiraz/],
  ["note/new", /Nose/],
  ["note/new/wine/W0002", /Les Essais/],
  ["note/draft/D0001", /Blind #1|Pinot Noir/],
  ["note/new/at/RT-2026-07-01-bbbb/blind", /blind/i],
  ["blind", /blind/i],
  ["tastings", /July dinner/],
  ["tastings/RT-2026-07-01-bbbb", /July dinner/],
  ["tastings/RT-2026-03-01-aaaa", /Reds in March/],
  ["overview", /bottles/i],
  ["history", /Dinner/],
  ["producers", /Example Estate/],
  ["sales", /Sam|Brut/],
  ["list", /Brut/],
  ["forsale", /June offer/],
  ["forsale/SL1", /Old Block Shiraz/],
  ["forsale/SL1/find", /A1/],
  ["groupbuys", /Summer whites/],
  ["settings", /Your cellar/],
  ["settings/cellar", /Places/],
  ["settings/storage", /Box colours|boxes/i],
  ["settings/purchases", /GST/],
  ["settings/groupbuys", /Alex/],
  ["settings/display", /Text size/],
  ["settings/account", /Last backup/],
  ["help", /Open a bottle/],
  ["diagnostics", /All 5 wines have correct bottle counts/],
  ["no-such-page", /Old Block Shiraz/],
];

describe("every screen opens", () => {
  it.each(SCREENS)("%s", async (route, shows) => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await start(route);
    await until(() => expect(box.querySelector("main")!.textContent).toMatch(shows));
    expect(box.querySelector(".crash"), text().slice(0, 300)).toBeNull();
    expect(book.written).toEqual([]);
    // There's no graphics card here, so the 3D bottles can't draw (the page goes on without them).
    expect(errors.mock.calls.map((c) => c.map(String).join(" ").slice(0, 300)).filter((m) => !/WebGL/.test(m))).toEqual([]);
    errors.mockRestore();
  });

  it("wines, notes and tastings that aren't there don't break the app", async () => {
    await start();
    for (const route of ["wine/W0999", "note/T99999", "note/T99999/edit", "note/draft/D9999", "tastings/RT-none", "forsale/SL-none", "forsale/SL-none/find", "storage/kc/Z9", "edit/W0999", "sell/W0999", "groupbuys/GB-none"]) {
      await open(route);
      await act(async () => {});
      expect(box.querySelector(".crash"), route).toBeNull();
    }
  });
});

describe("a cellar just started", () => {
  it.each(["cellar", "notes", "overview", "list", "tastings", "storage", "producers", "history", "sales", "settings/account"])("%s", async (route) => {
    for (const name of ["Opened", "Sold", "Purchases", "GroupBuys", "SaleLists", "Tastings", "Reserved", "Drafts", "AppSettings"]) book.removeTable(name);
    for (const name of ["Inventory", "Tasted"]) {
      const t = book.table(name);
      book.grid(t.sheet).splice(1, t.rows - 1, Array(t.cols).fill(""));
      t.rows = 2;
    }
    await start(route);
    await act(async () => {});
    expect(box.querySelector(".crash")).toBeNull();
    expect(drive.in(config.backupFolder)).toEqual([]);
  });
});

describe("whole jobs", () => {
  it("opens a bottle from its page, and undoes it", async () => {
    const before = book.everything();
    await start("wine/W0002");
    await tap("Open a bottle");
    await until(() => expect(box.querySelector(".modal, [role=dialog]")).toBeTruthy());
    const dialog = box.querySelector(".modal, [role=dialog]")!;
    await act(async () => dialog.querySelector<HTMLElement>("button.primary")!.click());
    await until(() => expect(book.row("Inventory", "WineID", "W0002")["Qty Home"]).toBe(1));
    expect(book.rows("Opened")).toHaveLength(2);
    await until(() => button("Undo"));
    await tap("Undo");
    await until(() => expect(book.everything()).toEqual(before));
  });

  it("opens a wine kept in both places from Home, whichever screen you use", async () => {
    await start("open/W0001");
    await tap(/^Open 1 bottle|^Open a bottle|^Open$/);
    await until(() => expect(book.rows("Opened")).toHaveLength(2));
    expect(book.rows("Opened")[1]).toMatchObject({ WineID: "W0001", From: "Home" });
    expect(book.row("Inventory", "WineID", "W0001")).toMatchObject({ "Qty K Cellars": 3, "Qty Home": 0 });
  });

  it("takes in part of an order, says what's left, and undoes it", async () => {
    await start("arrivals");
    await act(async () => box.querySelector<HTMLElement>(".ar-tick input")!.click());
    expect(text()).toMatch(/all 2/);
    await tap(/^One fewer of/);
    expect(text()).toMatch(/1 of 2/);
    await tap(/1 wine arrived · 1 bottle$/);
    expect(box.querySelector(".save-bar")!.textContent).toMatch(/Which box\?/);
    expect(book.written).toEqual([]);
    await tap("Leave not placed");
    await until(() => expect(book.row("Inventory", "WineID", "W0004")).toMatchObject({ Status: "", "Qty K Cellars": 1, "K Cellars Box": "", "On the Way": 1 }));
    await until(() => expect(text()).toMatch(/1 still on the way/));
    expect(book.rows("GroupBuys").map((r) => r.Arrived)).toEqual(["", ""]);
    await tap("Undo");
    await until(() => expect(book.row("Inventory", "WineID", "W0004")).toMatchObject({ Status: "NYA", "Qty K Cellars": 2, "On the Way": "" }));
  });

  it("shows bottles on the way beside the ones here, and takes them in from the wine's page", async () => {
    await receiveBottles(file.id, "W0002", "K Cellars", 6, { notYetArrived: true });
    await start("cellar");
    await until(() => expect(text()).toMatch(/6 on the way/));
    await open("wine/W0002");
    await until(() => expect(text()).toMatch(/On the way6/));
    button("Open a bottle"); // still the main thing to do
    await tap("Arrived");
    await until(() => button("Fewer"));
    await tap("Fewer");
    await tap("Fewer");
    await tap(/4 of 6 arrived at/);
    expect(text()).toMatch(/Which (box|rack)\?/);
    await tap("Leave not placed");
    await until(() => expect(book.row("Inventory", "WineID", "W0002")["On the Way"]).toBe(2));
  });

  it("a Group Buy marked arrived takes in your share of that order only", async () => {
    await receiveBottles(file.id, "W0004", "K Cellars", 3, { notYetArrived: true }); // ordered elsewhere too
    await start("groupbuys");
    await tap(/^Summer whites/);
    await until(() => button("Arrived?"));
    await tap("Arrived?");
    await until(() => expect(text()).toMatch(/Where are your bottles\?/));
    await act(async () => [...box.querySelectorAll<HTMLElement>(".modal button.primary, [role=dialog] button.primary")].pop()!.click());
    expect(text()).toMatch(/Which box\?/);
    expect(book.rows("GroupBuys").map((r) => r.Arrived)).toEqual(["", ""]);
    await tap("Leave not placed");
    await until(() => expect(book.rows("GroupBuys").map((r) => r.Arrived)).toEqual(["Yes", "Yes"]));
    expect(book.row("Inventory", "WineID", "W0004")).toMatchObject({ Status: "", "Qty K Cellars": 2, "On the Way": 3 });
  });

  it("a Group Buy marked arrived goes into the box you choose, and sets its size when they fit", async () => {
    await smallBoxes();
    await start("groupbuys");
    await until(() => button(/^Summer whites/));
    if (!/Arrived\?/.test(text())) await tap(/^Summer whites/); // cards you opened stay open
    await until(() => button("Arrived?"));
    await tap("Arrived?");
    await until(() => expect(text()).toMatch(/Where are your bottles\?/));
    await pickBox("A1");
    expect(box.querySelector(".space-note")!.textContent).toMatch(/Only about 1 of the 2 will fit in A1/);
    await tap("They fit");
    await tap(/^✓ .*A1$/);
    await until(() => expect(book.rows("GroupBuys").map((r) => r.Arrived)).toEqual(["Yes", "Yes"]));
    expect(book.row("Inventory", "WineID", "W0004")).toMatchObject({ Status: "", "Qty K Cellars": 2, "K Cellars Box": "A1" });
    expect(book.rows("AppSettings").some((r) => /4\.4/.test(`${r.Value}`))).toBe(true);
    await until(() => expect(text()).toMatch(/arrived\. A1 now counts as full at this many/));
  });

  it("says when bottles won't fit, offers boxes that have the space, and learns when they do", async () => {
    await smallBoxes();
    const before = book.everything();
    await start("arrivals");
    await act(async () => box.querySelector<HTMLElement>(".ar-tick input")!.click());
    await pickBox("A2");
    expect(box.querySelector(".space-note")).toBeNull();
    await pickBox("A1");
    expect(box.querySelector(".space-note")!.textContent).toMatch(/Only about 1 of the 2 will fit in A1\./);
    await tap("They fit");
    expect(box.querySelector(".space-note")!.textContent).toMatch(/A1 will be set to hold this many/);
    await tap("They fit"); // and changing your mind
    const offered = [...box.querySelectorAll<HTMLElement>(".space-note .chip-btn")].map((b) => b.textContent);
    expect(offered).toEqual([expect.stringMatching(/^[A-C]\d · empty$/), expect.stringMatching(/^[A-C]\d · empty$/), "They fit"]);
    await tap(offered[0]!);
    expect(box.querySelector(".space-note")).toBeNull();
    expect(box.querySelector<HTMLSelectElement>(".spot-select select")!.value).toBe(offered[0]!.split(" ")[0]);
    await pickBox("A1");
    await tap("They fit");
    await tap(/1 wine arrived · 2 bottles$/);
    await until(() => expect(text()).toMatch(/A1 now counts as full at this many/));
    expect(book.row("Inventory", "WineID", "W0004")).toMatchObject({ "K Cellars Box": "A1", "Qty K Cellars": 2 });
    expect(book.rows("AppSettings").some((r) => /A1/.test(`${r.Setting} ${r.Value}`) && /4\.4/.test(`${r.Value}`))).toBe(true);
    await tap("Undo");
    await until(() => expect(text()).toMatch(/Undone: back on their way/));
    expect(book.row("Inventory", "WineID", "W0004")).toMatchObject({ Status: "NYA", "K Cellars Box": "" });
    expect(book.rows("AppSettings").some((r) => /4\.4/.test(`${r.Value}`))).toBe(false);
    expect(book.rows("Inventory")).toEqual(before.Inventory ?? book.rows("Inventory"));
  });

  it("never stops you: a full box still takes them, and keeps its size", async () => {
    await smallBoxes();
    await start("arrivals");
    await act(async () => box.querySelector<HTMLElement>(".ar-tick input")!.click());
    await pickBox("A1");
    await tap(/1 wine arrived · 2 bottles$/);
    await until(() => expect(book.row("Inventory", "WineID", "W0004")).toMatchObject({ "K Cellars Box": "A1" }));
    expect(book.rows("AppSettings").some((r) => /4\.4/.test(`${r.Value}`))).toBe(false);
  });

  it("Move asks which box, and leaves bottles not placed only when you say so", async () => {
    await start("wine/W0002");
    await tap("Move");
    await until(() => button("Move 2 bottles to K Cellars"));
    await tap("Move 2 bottles to K Cellars");
    expect(text()).toMatch(/Which box\?/);
    expect(book.written).toEqual([]);
    await tap("Leave not placed");
    await until(() => expect(book.row("Inventory", "WineID", "W0002")).toMatchObject({ "Qty K Cellars": 2, "K Cellars Box": "", "Qty Home": 0 }));
    // Placing them: staying not placed isn't one of the answers.
    await until(() => button("Place"));
    await tap("Place");
    await tap("Move 2 bottles to K Cellars");
    expect(text()).toMatch(/Which box\?/);
    expect(() => button("Leave not placed")).toThrow();
    await tap(/^A3/);
    await tap("Move 2 bottles to K Cellars · A3");
    await until(() => expect(book.row("Inventory", "WineID", "W0002")["K Cellars Box"]).toBe("A3"));
  });

  it("adding bottles to a box says when there isn't the space", async () => {
    await smallBoxes();
    await start("storage/kc/A1");
    await tap(/Add/);
    await enter(box.querySelector<HTMLInputElement>(".modal .search")!, "essais");
    await tap(/Les Essais/);
    expect(box.querySelector(".space-note")).toBeNull();
    await tap("More");
    expect(box.querySelector(".space-note")!.textContent).toMatch(/Only about 1 of the 2 will fit in A1/);
    await tap("They fit");
    await tap("Put 2 bottles in A1");
    await until(() => expect(text()).toMatch(/A1 now counts as full at this many/));
    expect(book.row("Inventory", "WineID", "W0002")).toMatchObject({ "K Cellars Box": "A1", "Home Rack": "" });
  });

  it("a purchase that's already here asks which rack; one on its way doesn't", async () => {
    await start("purchase/wine/W0002");
    await until(() => button("Home"));
    await tap("Home");
    await tap("Save 1 line");
    expect(box.querySelector(".save-bar")!.textContent).toMatch(/Which rack\?/);
    expect(book.written).toEqual([]);
    await pickBox("Rack 3");
    expect(box.querySelector(".which-box")).toBeNull();
    await tap("Save 1 line");
    await until(() => expect(book.row("Inventory", "WineID", "W0002")["Home Rack"]).toBe("Rack 2 (2), Rack 3 (1)"));
    await until(() => button("Add another purchase"));
    await tap("Add another purchase");
    await open("cellar");
    await open("purchase/wine/W0002");
    await tap("Save 1 line");
    await until(() => expect(book.row("Inventory", "WineID", "W0002")["On the Way"]).toBe(1));
  });

  it("a new wine asks which box for each place it's in", async () => {
    await start("add");
    const field = (label: RegExp) => [...box.querySelectorAll("label.field")].find((l) => label.test(l.textContent!))!.querySelector<HTMLInputElement | HTMLSelectElement>("input, select")!;
    await enter(field(/^Producer/), "Cave Inventée");
    await enter(field(/^Wine name/), "Cuvée Test");
    await enter(field(/^Type/), "Red");
    await enter(field(/^Bottles at K Cellars/), "2");
    await enter(field(/^Bottles at Home/), "1");
    await tap("Add wine");
    expect(text()).toMatch(/Which box\?/);
    await enter(box.querySelectorAll<HTMLSelectElement>(".spot-select select")[0], "C1");
    expect(text()).toMatch(/Which rack\?/);
    expect(book.written).toEqual([]);
    await tap("Leave not placed");
    await until(() => expect(book.row("Inventory", "Producer", "Cave Inventée")).toMatchObject({ "K Cellars Box": "C1", "Home Rack": "", "Qty K Cellars": 2, "Qty Home": 1 }));
  });

  it("bottles found in Adjust count ask which rack", async () => {
    await start("wine/W0002");
    await tap("Not here");
    await tap("Something else…");
    await until(() => button("Take off 1 bottle"));
    const more = () => act(async () => [...box.querySelectorAll<HTMLElement>(".modal button")].find((b) => b.textContent === "+" || b.getAttribute("aria-label") === "More")!.click());
    await more();
    await more();
    await tap("Add 1 bottle");
    expect(text()).toMatch(/Which rack\?/);
    await pickBox("Rack 1");
    await tap("Add 1 bottle");
    await until(() => expect(book.row("Inventory", "WineID", "W0002")["Home Rack"]).toBe("Rack 2 (2), Rack 1 (1)"));
  });

  it("a wine's card says which box or rack it's in", async () => {
    await start("cellar");
    await until(() => expect(text()).toMatch(/2 bottles · Home · Rack 2/));
    expect(text()).toMatch(/4 bottles · A1 ×2 · B2 ×1 · Rack 1 ×1/);
    expect(text()).toMatch(/6 bottles · K Cellars · L1/);
    // Some of them in no box: said so at the same place, by the place's name at the other.
    await receiveBottles(file.id, "W0003", "K Cellars", 1, {});
    await receiveBottles(file.id, "W0003", "Home", 2, {});
    await receiveBottles(file.id, "W0002", "Home", 1, {});
    await act(async () => root.unmount());
    root = createRoot(box);
    await start("cellar");
    await until(() => expect(text()).toMatch(/9 bottles · L1 ×6 · not placed ×1 · Home ×2/));
    expect(text()).toMatch(/3 bottles · Rack 2 ×2 · not placed ×1/);
  });

  it("counts one box in two taps when everything's there, and writes nothing", async () => {
    await start("storage/kc/L1");
    await tap(/Count$/);
    await until(() => button("All 6 here ✓"));
    await tap("All 6 here ✓");
    await until(() => expect(window.location.hash).toBe("#/storage/kc/L1"));
    expect(text()).toMatch(/L1: all 6 are here/);
    expect(book.written).toEqual([]);
  });

  it("counts one box with a bottle missing: it stays in your count unless you say more", async () => {
    const before = book.everything();
    await start("storage/kc/L1/count");
    await tap(/^One fewer/);
    expect(button("Can't find it").getAttribute("aria-checked")).toBe("true");
    await tap("Save · 1 missing");
    await until(() => expect(book.row("Inventory", "WineID", "W0003")).toMatchObject({ "Qty K Cellars": 6, "K Cellars Box": "L1 (5)" }));
    await until(() => expect(text()).toMatch(/L1 counted: 1 not placed now, but still in your count/));
    await tap("Undo");
    await until(() => expect(book.everything()).toEqual(before));
  });

  it("asks which box a bottle is in before saving that it moved", async () => {
    await start("storage/kc/L1/count");
    await tap(/^One fewer/);
    await tap("In another box");
    await tap("Save · 1 missing");
    expect(box.querySelector(".save-bar")!.textContent).toMatch(/Choose which box/);
    expect(book.written).toEqual([]);
    await enter(box.querySelector<HTMLSelectElement>(".st-why select")!, "C1");
    await tap("Save · 1 missing");
    await until(() => expect(book.row("Inventory", "WineID", "W0003")["K Cellars Box"]).toBe("L1 (5), C1 (1)"));
  });

  it("a bottle found in a box comes from where it was listed, or arrives if it was on the way", async () => {
    const before = book.everything();
    await start("storage/kc/A1/count");
    await tap("+ Found a bottle");
    const search = () => box.querySelector<HTMLInputElement>(".st-find input")!;
    await enter(search(), "essais");
    await tap(/Les Essais.*\+ Add$/);
    await enter(search(), "probe");
    await tap(/Probe Riesling.*\+ Add$/);
    expect(button("From Home · Rack 2").getAttribute("aria-checked")).toBe("true");
    expect(button("Arrived").getAttribute("aria-checked")).toBe("true");
    await tap(/^One more .*Probe Riesling/);
    await tap("Save · 3 found");
    await until(() => expect(book.rows("GroupBuys").map((r) => r.Arrived)).toEqual(["Yes", "Yes"]));
    expect(book.row("Inventory", "WineID", "W0002")).toMatchObject({ "Qty K Cellars": 1, "Qty Home": 1, "K Cellars Box": "A1" });
    expect(book.row("Inventory", "WineID", "W0004")).toMatchObject({ Status: "", "Qty K Cellars": 2, "K Cellars Box": "A1" });
    await until(() => button("Undo"));
    await tap("Undo");
    await until(() => expect(text()).toMatch(/Undone/));
    expect(book.rows("Inventory")).toEqual(before.Inventory);
    expect(book.rows("GroupBuys").map((r) => r.Arrived)).toEqual(["", ""]);
  });

  it("a box counted during a stocktake is part of it, as before", async () => {
    await start("stocktake");
    await tap("Start a stocktake");
    await open("storage/kc/L1");
    await until(() => button(/Count$/));
    await tap(/Count$/);
    await until(() => expect(window.location.hash).toBe("#/stocktake/box/kc/L1/storage"));
    await until(() => button("Box checked ✓ 6 bottles"));
  });

  it("says a bottle isn't in its box from the wine's page", async () => {
    const before = book.everything();
    await start("wine/W0002");
    await tap("Not here");
    await until(() => expect(text()).toMatch(/Not in Rack 2/));
    await tap("More"); // both of them
    await tap("Opened");
    await until(() => expect(book.rows("Opened")).toHaveLength(3));
    expect(book.row("Inventory", "WineID", "W0002")["Qty Home"]).toBe(0);
    await until(() => expect(text()).toMatch(/Rack 2: 2 opened today/));
    await tap("Undo");
    await until(() => expect(book.everything()).toEqual(before));
  });

  it("Not here: in another box opens Move with that many", async () => {
    await start("wine/W0002");
    await tap("Not here");
    await tap("In another rack");
    await until(() => button(/^Move 1 bottle to/));
    await tap(/^Rack 3/);
    await tap(/^Move 1 bottle to .*Rack 3/);
    await until(() => expect(book.row("Inventory", "WineID", "W0002")["Home Rack"]).toBe("Rack 2 (1), Rack 3 (1)"));
  });

  it("Not here: something else opens Adjust count, which asks why before taking a bottle off", async () => {
    await start("wine/W0002");
    await tap("Not here");
    await tap("Something else…");
    await until(() => button("Take off 1 bottle"));
    expect(box.querySelectorAll(".rm-reasons [aria-checked=true]")).toHaveLength(0);
    await tap("Take off 1 bottle");
    expect(text()).toMatch(/Say why first/);
    expect(book.written).toEqual([]);
    await tap("Broken or lost");
    await tap("Take off 1 bottle");
    await until(() => expect(book.rows("Stocktake")).toHaveLength(1));
    expect(book.row("Inventory", "WineID", "W0002")["Qty Home"]).toBe(1);
  });

  it("opens the boxes from the Cellar, if there are any", async () => {
    await start("cellar");
    await tap("Boxes and racks");
    await until(() => expect(window.location.hash).toBe("#/storage"));
    book.removeTable("AppSettings");
    await act(async () => root.unmount());
    root = createRoot(box);
    localStorage.clear();
    await start("cellar");
    expect(() => button("Boxes and racks")).toThrow();
  });

  it("choosing Home for a purchase means you have the bottles, unless you say otherwise", async () => {
    await start("purchase");
    const nya = () => [...box.querySelectorAll<HTMLLabelElement>("label.switch")].find((l) => /Not yet arrived/.test(l.textContent!))!.querySelector("input")!;
    expect(nya().checked).toBe(true);
    await tap("Home");
    expect(nya().checked).toBe(false);
    await tap("K Cellars");
    expect(nya().checked).toBe(true);
    await tap("Home");
    await act(async () => nya().click());
    await tap("K Cellars");
    await tap("Home");
    expect(nya().checked).toBe(true);
  });

  it("makes the weekly backup once the workbook has been read", async () => {
    localStorage.clear();
    await start();
    await until(() => expect(drive.in(config.backupFolder)).toHaveLength(1));
    expect(book.written).toEqual([]);
  });

  it("says so if the weekly backup fails, and the app carries on", async () => {
    localStorage.clear();
    drive.fail(/PUT .*Backups/, 507);
    await start();
    await until(() => expect(text()).toMatch(/This week's backup couldn't be made/));
    expect(text()).toMatch(/Old Block Shiraz/);
  });

  it("shows the weekly backup when it finishes after the screen was drawn", async () => {
    await start("settings/account");
    await until(() => expect(text()).toMatch(/Last backupNone yet/));
    await act(async () => void (await backUp(file)));
    await until(() => expect(text()).toMatch(/Last backup15 Jun 2026/));
  });

  it("goes back to a dated copy, and returns, though OneDrive's search finds neither", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await backUp(file);
    const copy = drive.in(config.backupFolder)[0];
    copy.book = madeUpCellar();
    copy.book.write("Inventory", "C2:C2", [["As it was then"]]);
    const choose = async (name: string) => {
      await open("settings/account");
      await until(() => button("Use a different workbook"));
      await tap("Use a different workbook");
      await until(() => button(/already have/i));
      await tap(/already have/i);
      await until(() => button(new RegExp(name)));
      const names = [...box.querySelectorAll(".picklist strong")].map((s) => s.textContent);
      await tap(new RegExp(name));
      await open("cellar");
      await until(() => expect(box.querySelector(".sync-dot")?.textContent).toBe("Saved"));
      return names;
    };
    await start("settings/account");
    expect(await choose("2026-06-15")).toEqual([file.name, copy.name]);
    await until(() => expect(text()).toMatch(/As it was then/));
    // The copy is itself copied before anything can change it.
    await until(() => expect(drive.in(config.backupFolder)).toHaveLength(2));
    expect(await choose(file.name)).toEqual([file.name, copy.name.replace(".xlsx", " 2026-06-15.xlsx"), copy.name]);
    await until(() => expect(text()).not.toMatch(/As it was then/));
  });

  it("changing workbook isn't undone by an update that was still running", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await start("settings/account");
    await until(() => button("Use a different workbook"));
    await act(async () => {
      button(/Refresh now/).click();
      button("Use a different workbook").click();
    });
    await tap(/already have/i);
    await until(() => button(new RegExp(file.name)));
    await act(() => new Promise((r) => setTimeout(r, 300)));
    expect(box.querySelector(".picklist")).toBeTruthy();
    expect(document.body.classList.contains("updating")).toBe(false);
  });

  it("backs up when asked, and shows when", async () => {
    await start("settings/account");
    await until(() => expect(text()).toMatch(/Last backupNone yet/));
    await tap("Back up now");
    await until(() => expect(text()).toMatch(/Last backup15 Jun 2026/));
    expect(drive.in(config.backupFolder)).toHaveLength(1);
  });
});

describe("when a screen stops with an error", () => {
  function Broken(): never {
    throw new Error("Made-up fault");
  }

  it("says so in place of that screen, and another page works", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const draw = (page: string) => act(async () => root.render(<CrashGuard page={page}>{page === "bad" ? <Broken /> : <p>Fine</p>}</CrashGuard>));
    await draw("bad");
    expect(text()).toMatch(/This screen had to stop/);
    expect(text()).toMatch(/Made-up fault/);
    await draw("good");
    expect(text()).toBe("Fine");
    errors.mockRestore();
  });

  it("offers to start afresh when reloading didn't help", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const crash = () => act(async () => root.render(<CrashGuard key={Math.random()}><Broken /></CrashGuard>));
    await crash();
    expect(text()).toMatch(/The app had to stop/);
    expect(text()).not.toMatch(/Start afresh/);
    await crash();
    expect(text()).toMatch(/Start afresh/);
    errors.mockRestore();
  });

  it("reports what's needed to find the fault", () => {
    window.location.hash = "#/wine/W0001";
    const r = crashReport(new TypeError("x is undefined"), "\n at WineDetail");
    expect(r).toMatch(/#\/wine\/W0001/);
    expect(r).toMatch(/TypeError: x is undefined/);
    expect(r).toMatch(/at WineDetail/);
  });
});
