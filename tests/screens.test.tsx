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
    await until(() => expect(book.row("Inventory", "WineID", "W0004")).toMatchObject({ Status: "", "Qty K Cellars": 1, "On the Way": 1 }));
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
    await until(() => expect(book.rows("GroupBuys").map((r) => r.Arrived)).toEqual(["Yes", "Yes"]));
    expect(book.row("Inventory", "WineID", "W0004")).toMatchObject({ Status: "", "Qty K Cellars": 2, "On the Way": 3 });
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
