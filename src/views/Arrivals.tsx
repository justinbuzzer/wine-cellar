// Arrivals: the wines on their way, grouped by order. Tick what came (− + when it's only
// some of a wine's bottles; the rest stay on the way), or let a photo of the bottles or the
// delivery note tick and count it; choose where it goes; then one tap marks it arrived, puts it in its box and ticks its Group Buy line. Bottles in
// the photo that weren't on their way can go straight into Add a purchase.

import { Icon } from "../icons";
import { useMemo, useState } from "react";
import { lastPurchaseOf } from "../corrections";
import { shortName, type Wine } from "../data";
import { arriveGroupBuyWines, newlyArrived, unarriveGroupBuyRows, type Came } from "../groupbuys";
import { markArrived, undoArrived } from "../inventory";
import { groupBottles, planInvoice, type Invoice } from "../invoicemodel";
import { bottleTitle, labelReaderOn, matchLabel, type LabelResult } from "../label";
import { activeLocations, isActive, placeName, type Location } from "../locations";
import { GST_RATE } from "../purchase";
import type { Purchase } from "../purchasemodel";
import type { GbRow } from "../groupbuymodel";
import { seedPurchase } from "../purchaseseed";
import { go, href } from "../router";
import { comingOf, onOrder, spotName } from "../spots";
import { describeError, useWorkbook } from "../store";
import { bottles, celebrate, Modal, TypeDot, useToast } from "../ui";
import PurchasePhotos from "./PurchasePhotos";
import { chooseText, needsBox, NEW_LOOSE, SpotSelect, useFits, useResolveSpot, WhichBox, type BoxPick } from "./SpotPicker";

interface Order {
  key: string;
  title: string;
  /** For sorting: the order's date ("" when unknown). */
  date: string;
  wines: Wine[];
}

/** Read from a photo or delivery note. */
interface Found {
  label: LabelResult;
  bottles: number;
  price: string;
  check: string | null;
}

const fmtDay = (iso: string | null) =>
  iso ? new Date(`${iso}T00:00:00`).toLocaleDateString("en-SG", { day: "numeric", month: "short", year: "numeric" }) : "no date";

/**
 * Wines on their way, by the order they came in: a Group Buy, a purchase (merchant and
 * date), or for wines bought before the purchase log, the merchant on the wine.
 */
export function ordersOf(wines: Wine[], purchases: Purchase[], groupBuys: GbRow[]): Order[] {
  const m = new Map<string, Order>();
  for (const w of wines) {
    // The Group Buy still to come; a wine you also have may have come in an earlier one.
    const lines = groupBuys.filter((r) => r.wineId === w.wineId);
    const gb = lines.find((r) => !r.arrived) ?? (onOrder(w) ? lines[0] : undefined);
    const p = gb ? null : lastPurchaseOf(purchases, w.wineId ?? "");
    const key = gb ? `gb|${gb.groupId}` : p ? `p|${p.source ?? ""}|${p.date ?? ""}` : `w|${(w.source ?? "").toLowerCase()}`;
    const title = gb
      ? `Group Buy · ${gb.groupName || gb.merchant || (gb.date ? fmtDay(gb.date) : "no name")}`
      : p
        ? `${p.source || "No merchant"} · ${fmtDay(p.date)}`
        : w.source || "No merchant";
    const date = gb?.date ?? p?.date ?? "";
    const o = m.get(key) ?? { key, title, date, wines: [] };
    o.wines.push(w);
    m.set(key, o);
  }
  const byName = (a: Wine, b: Wine) => (a.producer ?? "").localeCompare(b.producer ?? "") || shortName(a).localeCompare(shortName(b));
  // Dated orders first, oldest first (waiting longest); then by merchant.
  return [...m.values()]
    .map((o) => ({ ...o, wines: o.wines.sort(byName) }))
    .sort((a, b) => (!a.date !== !b.date ? (a.date ? -1 : 1) : a.date.localeCompare(b.date) || a.title.localeCompare(b.title)));
}

const boxText = (s: BoxPick, loc: Location) => (s === undefined ? chooseText(loc) : s === NEW_LOOSE ? "new loose box" : spotName(s));

export default function Arrivals() {
  const { data, putWine, putGroupBuys } = useWorkbook();
  const toast = useToast();
  const resolveSpot = useResolveSpot();
  const file = data.file.id;
  const waiting = useMemo(() => data.wines.filter((w) => w.wineId && comingOf(w) > 0), [data.wines]);
  const orders = useMemo(() => ordersOf(waiting, data.purchases, data.groupBuys), [waiting, data.purchases, data.groupBuys]);

  const [ticked, setTicked] = useState<Set<string>>(new Set());
  /** How many of a wine came, when it isn't all of them. */
  const [came, setCame] = useState<Record<string, number>>({});
  /** Bottles of each wine seen in the photos. */
  const [seen, setSeen] = useState<Map<string, number>>(new Map());
  /** In a photo, but not on its way. */
  const [extras, setExtras] = useState<(Found & { key: string })[]>([]);
  const [doc, setDoc] = useState<{ merchant: string; date: string } | null>(null);
  const [locPick, setLocPick] = useState<Location | null>(null);
  const [spot, setSpot] = useState<BoxPick>(undefined);
  const [ask, setAsk] = useState(false);
  const fits = useFits();
  /** A different box for one wine. */
  const [own, setOwn] = useState<Record<string, BoxPick>>({});
  const [editing, setEditing] = useState<Wine | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");

  const chosen = waiting.filter((w) => ticked.has(w.wineId!));
  // Where they go: as you choose, else Home when every ticked wine was bought for Home.
  const homeOnly = chosen.length > 0 && chosen.every((w) => (w.home ?? 0) > 0 && (w.kc ?? 0) === 0);
  const loc: Location = locPick ?? (!isActive("K Cellars") || (homeOnly && isActive("Home")) ? "Home" : "K Cellars");
  const boxFor = (w: Wine): BoxPick => own[w.wineId!] === undefined ? spot : own[w.wineId!];
  /** The ticked bottles going into a box. */
  const goingTo = (s: BoxPick) => chosen.filter((w) => boxFor(w) === s).map((w) => ({ w, n: cameOf(w) }));
  const unboxed = chosen.some((w) => needsBox(data.layout, loc, boxFor(w)));
  const cameOf = (w: Wine) => Math.min(came[w.wineId!] ?? comingOf(w), comingOf(w));
  const total = chosen.reduce((s, w) => s + cameOf(w), 0);
  /** Bottles of the ticked wines that didn't come this time. */
  const later = chosen.reduce((s, w) => s + comingOf(w) - cameOf(w), 0);

  const toggle = (ids: string[], on: boolean) =>
    setTicked((t) => {
      const n = new Set(t);
      for (const id of ids) {
        if (on) n.add(id);
        else n.delete(id);
      }
      return n;
    });

  function pickLoc(l: Location) {
    setLocPick(l);
    setSpot(undefined);
    setOwn({});
    setAsk(false);
  }

  /** Ticks the wines the photo shows; the rest are listed as not on their way. */
  function fromFound(found: Found[]) {
    if (!found.length) {
      toast({ text: "No wine labels could be read in that photo.", error: true });
      return;
    }
    const nextSeen = new Map(seen);
    const hits = new Set<string>();
    const more: (Found & { key: string })[] = [];
    for (const f of found) {
      const m = matchLabel(f.label, waiting, []).filter((x) => x.kind === "cellar");
      const pick = m.find((x) => x.exact) ?? (m.length === 1 ? m[0] : null);
      const id = pick ? (pick.wine as Wine).wineId : null;
      if (id) {
        nextSeen.set(id, (nextSeen.get(id) ?? 0) + f.bottles);
        hits.add(id);
      } else more.push({ ...f, key: `${Date.now()}-${more.length}-${bottleTitle(f.label)}` });
    }
    setSeen(nextSeen);
    // The photo's count is how many came (up to what's on the way); − + changes it.
    setCame((c) => ({ ...c, ...Object.fromEntries([...hits].map((id) => [id, nextSeen.get(id)!])) }));
    toggle([...hits], true);
    setExtras((e) => [...e, ...more]);
    toast({
      text: [
        hits.size ? `Ticked ${hits.size} wine${hits.size === 1 ? "" : "s"} from the photo` : "Nothing in the photo is on its way",
        more.length ? `${more.length} not on ${more.length === 1 ? "its" : "their"} way` : null,
      ].filter(Boolean).join(" · ") + ".",
    });
  }

  /** `skip`: those without a box are left not placed. */
  async function save(skip = false) {
    if (unboxed && !skip) return setAsk(true);
    setAsk(false);
    setBusy(true);
    let done = 0;
    const resolved = new Map<BoxPick, string | null>();
    const resolve = async (s: BoxPick) => {
      // A "new loose box" is made once, however many wines go into it.
      if (!resolved.has(s)) resolved.set(s, await resolveSpot(s));
      return resolved.get(s) ?? null;
    };
    const before = chosen.map((w) => ({ ...w }));
    const gone: Came[] = chosen.map((w) => ({ wineId: w.wineId!, n: cameOf(w), left: comingOf(w) - cameOf(w) }));
    const gbBefore = data.groupBuys;
    const into = [...new Set(chosen.map(boxFor))].map((s) => ({ loc, spot: s, going: goingTo(s) }));
    try {
      for (const w of chosen) {
        setStep(`${done + 1} of ${chosen.length}`);
        putWine(await markArrived(file, w.wineId!, loc, await resolve(boxFor(w)), cameOf(w)));
        done++;
      }
      // Their Group Buy lines (where you bought them in one) have arrived too.
      const gb = await arriveGroupBuyWines(file, gone).catch(() => null);
      if (gb) putGroupBuys(gb);
      const ticked = gb ? newlyArrived(gbBefore, gb) : [];
      const learned = await fits.learn(into);
      celebrate("arrive");
      toast({
        text: `${done} wine${done === 1 ? "" : "s"} arrived at ${placeName(loc)} · ${bottles(total)}${gb ? ", and in Group Buys" : ""}.${learned.note}${later ? ` ${later} still on the way.` : ""}`,
        action: {
          label: "Undo",
          run: async () => {
            try {
              for (const w of before) putWine(await undoArrived(file, w));
              if (ticked.length) putGroupBuys(await unarriveGroupBuyRows(file, ticked));
              await learned.undo();
              toast({ text: "Undone: back on their way." });
            } catch (e) {
              toast({ text: describeError(e), error: true });
            }
          },
        },
      });
      setTicked(new Set());
      setSeen(new Map());
      setCame({});
      setOwn({});
    } catch (e) {
      toast({ text: `${done} of ${chosen.length} marked as arrived, then: ${describeError(e)}`, error: true });
    } finally {
      setBusy(false);
      setStep("");
    }
  }

  /** Not on their way: into Add a purchase, filled in and already arrived where you chose. */
  function addAsPurchase() {
    seedPurchase({
      lines: extras.map(({ label, bottles: n, price, check }) => ({ label, bottles: n, price, check })),
      merchant: doc?.merchant,
      date: doc?.date,
      where: loc,
      spot,
    });
    go("purchase/photo");
  }

  if (!waiting.length && !extras.length) {
    return (
      <>
        <a className="back" href={href("cellar")}>← Cellar</a>
        <h2 className="st-title">Arrivals</h2>
        <section className="card">
          <p className="muted">Nothing is on its way.</p>
        </section>
      </>
    );
  }

  return (
    <>
      <a className="back" href={href("cellar")}>← Cellar</a>
      <div className="card-head">
        <h2 className="st-title">Arrivals</h2>
        <span className="muted small">
          {waiting.length} wine{waiting.length === 1 ? "" : "s"} · {bottles(waiting.reduce((s, w) => s + comingOf(w), 0))} on the way
        </span>
      </div>

      {labelReaderOn() && (
        <PurchasePhotos
          bottlesText="Bottles"
          invoiceText="Delivery note"
          docName="delivery note"
          bottlesFirst
          hint={null}
          onBottles={(found) => fromFound(groupBottles(found).map((g) => ({ label: g.label, bottles: g.count, price: "", check: null })))}
          onInvoice={(inv: Invoice) => {
            setDoc({ merchant: inv.merchant, date: inv.date });
            fromFound(planInvoice(inv, GST_RATE).lines.map((l) => ({ label: l.label, bottles: l.bottles, price: l.price, check: l.check })));
          }}
        />
      )}

      {orders.map((o) => {
        const ids = o.wines.map((w) => w.wineId!);
        const all = ids.every((id) => ticked.has(id));
        return (
          <section key={o.key} className="card ar-order">
            <div className="ar-order-head">
              <strong>{o.title}</strong>
              <button type="button" className="link small" onClick={() => toggle(ids, !all)}>{all ? "Untick all" : "Tick all"}</button>
            </div>
            {o.wines.map((w) => (
              <WineTick
                key={w.wineId}
                w={w}
                on={ticked.has(w.wineId!)}
                seen={seen.get(w.wineId!)}
                came={cameOf(w)}
                onCame={(n) => setCame((c) => ({ ...c, [w.wineId!]: n }))}
                onToggle={() => toggle([w.wineId!], !ticked.has(w.wineId!))}
              />
            ))}
          </section>
        );
      })}

      {extras.length > 0 && (
        <section className="card ar-order">
          <div className="ar-order-head">
            <strong>In the photo, not on its way</strong>
          </div>
          {extras.map((x) => (
            <div key={x.key} className="ar-row">
              <span className="ar-name">
                {bottleTitle(x.label)} <span className="muted">×{x.bottles}</span>
              </span>
              <button type="button" className="link" aria-label={`Leave out ${bottleTitle(x.label)}`} onClick={() => setExtras((e) => e.filter((y) => y.key !== x.key))}>✕</button>
            </div>
          ))}
          <div className="actions">
            <button type="button" onClick={addAsPurchase}>Add as a purchase →</button>
          </div>
        </section>
      )}

      {chosen.length > 0 && (
        <section id="ar-where" className="card ar-where">
          <div className="seg">
            {activeLocations().map((l) => (
              <button key={l} className={l === loc ? "on" : ""} onClick={() => pickLoc(l)}>{placeName(l)}</button>
            ))}
          </div>
          <SpotSelect loc={loc} value={spot} onChange={setSpot} ask={ask && unboxed} going={goingTo(spot)} fits={fits} />
          <div className="ar-chosen">
            {chosen.map((w) => (
              <div key={w.wineId} className="ar-row">
                <span className="ar-name">
                  <TypeDot type={w.type} /> {w.producer} {shortName(w)} {w.vintage ?? ""} <span className="muted">×{cameOf(w)}</span>
                </span>
                <button type="button" className="chip-btn ar-box" onClick={() => setEditing(w)} aria-label={`Box for ${w.producer ?? ""} ${shortName(w)}`}>
                  {boxText(boxFor(w), loc)}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {chosen.length > 0 && (
        <div className={`save-bar ar-bar${later > 0 ? " split" : ""}${ask && unboxed ? " ask" : ""}`}>
          {ask && unboxed && <WhichBox loc={loc} busy={busy} onSkip={() => void save(true)} />}
          {/* Where they'll go, with a way down to change it (the list can be long). */}
          <button type="button" className="link small ar-dest" onClick={() => document.getElementById("ar-where")?.scrollIntoView({ behavior: "smooth", block: "center" })}>
            {placeName(loc)} · {boxText(spot, loc)} ▾
          </button>
          {later > 0 && <span className="muted small">{later} still on the way</span>}
          <button className="primary" disabled={busy} onClick={() => void save()}>
            {busy ? `Saving ${step}…` : `✓ ${chosen.length} wine${chosen.length === 1 ? "" : "s"} arrived · ${bottles(total)}`}
          </button>
        </div>
      )}

      {editing && (
        <Modal title={`${editing.producer ?? ""} ${shortName(editing)} ${editing.vintage ?? ""}`.trim()} onClose={() => setEditing(null)}>
          <SpotSelect
            loc={loc}
            value={boxFor(editing)}
            onChange={(s) => setOwn((o) => ({ ...o, [editing.wineId!]: s }))}
            going={goingTo(boxFor(editing))}
            fits={fits}
          />
          <div className="actions">
            <button className="primary" onClick={() => setEditing(null)}>Done</button>
          </div>
        </Modal>
      )}
    </>
  );
}

/** A wine on its way. Ticked with more than one bottle to come, − + say how many did. */
function WineTick({ w, on, seen, came, onCame, onToggle }: { w: Wine; on: boolean; seen: number | undefined; came: number; onCame: (n: number) => void; onToggle: () => void }) {
  const all = comingOf(w);
  const title = `${w.producer ?? ""} ${shortName(w)}`;
  return (
    <div className={`ar-row${on ? " on" : ""}`}>
      <label className="ar-tick">
        <input type="checkbox" checked={on} onChange={onToggle} />
        <span className="ar-name">
          <TypeDot type={w.type} /> {w.producer} {shortName(w)} {w.vintage ?? ""}
        </span>
      </label>
      {/* More in the photo than were ordered: worth a look. */}
      {seen !== undefined && (
        <span className={`ar-seen${seen > all ? " warn" : ""}`} aria-label={`${seen} in the photo`}>
          <Icon name="camera" /> {seen}
        </span>
      )}
      {on && all > 1 ? (
        <span className="ar-count">
          <button type="button" disabled={came <= 1} onClick={() => onCame(came - 1)} aria-label={`One fewer of ${title} came`}>−</button>
          <span aria-live="polite">{came === all ? `all ${all}` : `${came} of ${all}`}</span>
          <button type="button" disabled={came >= all} onClick={() => onCame(came + 1)} aria-label={`One more of ${title} came`}>+</button>
        </span>
      ) : (
        <span className="muted">×{all}</span>
      )}
    </div>
  );
}
