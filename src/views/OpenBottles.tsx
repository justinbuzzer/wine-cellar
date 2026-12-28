// Open bottles: one or several wines at once, from a photo of the bottles, a search, or
// wines picked in the Cellar. Each comes from K Cellars first (or Home), a box and how
// many; a bottle reserved for a tasting can be opened for it. One tap opens them all
// (Undo puts them back), then ✍ Start notes makes a draft for each. Bottles in the photo
// that aren't in your cellar can be a note only.

import { Icon } from "../icons";
import { useMemo, useState } from "react";
import { shortName, type Cell, type Wine } from "../data";
import { addDrafts, deleteDrafts } from "../drafts";
import { groupBottles } from "../invoicemodel";
import { bottleTitle, labelReaderOn, matchLabel, type LabelResult } from "../label";
import { openLineUp, undoLineUp, type Pour } from "../lineup";
import { LOCATIONS, type Location } from "../locations";
import { EMPTY, toCells, wineFields } from "../noteState";
import { todayIso } from "../notesmodel";
import { defaultOccasion, freeOf, type Held } from "../reservemodel";
import { useOccasions } from "../occasions";
import { revealNote } from "../reveal";
import { go, href } from "../router";
import { placementOf } from "../spots";
import { describeError, useWorkbook } from "../store";
import { bottles, celebrate, Stepper, TypeDot, useToast } from "../ui";
import LabelFill from "./LabelFill";
import { useHeld } from "./Tastings";
import { sellable, WinePicker } from "./SellForm";
import { firstSpot, FromSpot } from "./WineDetail";

interface Line {
  key: string;
  wineId: string;
  from: Location;
  spot: string | null;
  n: number;
  /** Opened for this tasting (its reserved bottles). */
  forId: string | null;
  /** Bottles of it in the photos. */
  seen?: number;
}

interface Extra {
  key: string;
  label: LabelResult;
  bottles: number;
  /** ✍ Note only: a draft note from the label, the cellar left as it is. */
  note: boolean;
}

const at = (w: Wine, l: Location) => (l === "Home" ? w.home ?? 0 : w.kc ?? 0);
let keys = 0;
const newKey = () => `o${++keys}`;

/** How many can come from this place (and box). */
function most(w: Wine, l: Location, spot: string | null): number {
  const p = placementOf(w, l);
  if (spot === null) return p.spots.length && p.unplaced > 0 ? p.unplaced : at(w, l);
  return p.spots.find((x) => x.spot === spot)?.n ?? at(w, l);
}

/** A wine's line: from Home first (as on the wine's own page), its first box, for a tasting only when every bottle is held for that one tasting. */
function lineFor(w: Wine, held: Held | undefined, n = 1, seen?: number): Line {
  const from: Location = at(w, "Home") > 0 ? "Home" : "K Cellars";
  const spot = firstSpot(w, from);
  const forId = held && freeOf(w, held) === 0 && held.by.length === 1 ? held.by[0].id : null;
  return { key: newKey(), wineId: w.wineId!, from, spot, n: Math.max(1, Math.min(n, most(w, from, spot))), forId, seen };
}

/** #/open, or #/open/<ids> (wines picked in the Cellar). */
export default function OpenBottles({ preselect }: { preselect?: string }) {
  const { data, putWine, putOpening, removeOpening, putReserves, putDraft, removeDraft } = useWorkbook();
  const toast = useToast();
  const held = useHeld();
  const occasions = useOccasions();
  const file = data.file.id;
  const byId = useMemo(() => new Map(data.wines.map((w) => [w.wineId ?? "", w])), [data.wines]);
  const inStock = useMemo(() => data.wines.filter((w) => w.wineId && sellable(w)), [data.wines]);

  const [lines, setLines] = useState<Line[]>(() =>
    (preselect ?? "")
      .split(",")
      .map((id) => byId.get(id))
      .filter((w): w is Wine => !!w && sellable(w))
      .map((w) => lineFor(w, held.get(w.wineId!))),
  );
  const [extras, setExtras] = useState<Extra[]>([]);
  const [photo, setPhoto] = useState(false);
  const [date, setDate] = useState(todayIso());
  const [occasion, setOccasion] = useState("");
  const [busy, setBusy] = useState(false);
  /** After opening: the wines opened, for ✍ Start notes. */
  const [opened, setOpened] = useState<Wine[] | null>(null);

  const setLine = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const total = lines.reduce((s, l) => s + l.n, 0);
  const noteOnly = extras.filter((x) => x.note);

  function add(w: Wine, n = 1, seen?: number) {
    setLines((ls) => {
      const have = ls.find((l) => l.wineId === w.wineId);
      if (!have) return [...ls, lineFor(w, held.get(w.wineId!), n, seen)];
      const max = most(w, have.from, have.spot);
      return ls.map((l) => (l === have ? { ...l, n: Math.min(max, l.n + n), seen: seen !== undefined ? (l.seen ?? 0) + seen : l.seen } : l));
    });
  }

  /** The wines in the photo become lines; the rest are listed, ready to be a note only. */
  function fromPhoto(found: LabelResult[]) {
    setPhoto(false);
    const groups = groupBottles(found);
    if (!groups.length) {
      toast({ text: "No wine labels could be read in that photo.", error: true });
      return;
    }
    let hits = 0;
    const more: Extra[] = [];
    for (const g of groups) {
      const m = matchLabel(g.label, inStock, []).filter((x) => x.kind === "cellar");
      const pick = m.find((x) => x.exact) ?? (m.length === 1 ? m[0] : null);
      if (pick) {
        add(pick.wine as Wine, g.count, g.count);
        hits++;
      } else more.push({ key: newKey(), label: g.label, bottles: g.count, note: false });
    }
    setExtras((e) => [...e, ...more]);
    toast({
      text: [
        hits ? `${hits} wine${hits === 1 ? "" : "s"} from your cellar` : "Nothing in the photo is in your cellar",
        more.length ? `${more.length} not in your cellar` : null,
      ].filter(Boolean).join(" · ") + ".",
    });
  }

  async function open() {
    setBusy(true);
    const pours: Pour[] = lines.map((l) => ({ wineId: l.wineId, tastingId: l.forId ?? "", from: l.from, spot: l.spot, n: l.n }));
    // The occasion, or the tasting's name when every bottle is for one tasting.
    const tastings = [...new Set(lines.map((l) => l.forId))];
    const tastingName = tastings.length === 1 && tastings[0] ? held.get(lines[0].wineId)?.by.find((b) => b.id === tastings[0])?.name : undefined;
    const occ = occasion.trim() || tastingName || "";
    try {
      const res = await openLineUp(file, pours, date, occ);
      res.wines.forEach(putWine);
      res.openings.forEach(putOpening);
      if (res.rows) putReserves(res.rows);
      setOpened(lines.map((l) => res.wines.find((w) => w.wineId === l.wineId) ?? byId.get(l.wineId)!).filter(Boolean));
      setLines([]);
      celebrate("pour");
      toast({
        text: res.logError
          ? `Opened ${bottles(total)}, but the bottle history couldn't be updated: ${describeError(res.logError)}`
          : `Opened ${bottles(total)}. Enjoy!`,
        error: !!res.logError,
        action: {
          label: "Undo",
          run: async () => {
            try {
              const u = await undoLineUp(file, res);
              u.wines.forEach(putWine);
              res.openings.forEach((o) => removeOpening(o.openId));
              putReserves(u.rows);
              setOpened(null);
              toast({ text: "Undone: the bottles are back." });
            } catch (e) {
              toast({ text: describeError(e), error: true });
            }
          },
        },
      });
    } catch (e) {
      toast({ text: describeError(e), error: true });
    } finally {
      setBusy(false);
    }
  }

  /** One draft per wine opened, and per note-only bottle: dated, with the occasion. */
  async function startNotes(wines: Wine[]) {
    // On the tasting of that day, if there is one.
    const base = { ...EMPTY, date, source: occasion.trim(), occasionId: defaultOccasion(occasions, date)?.id ?? "" };
    const list: Record<string, Cell>[] = [
      ...wines.map((w) => ({ ...toCells({ ...base, ...wineFields(w) }), Score: "" })),
      ...noteOnly.map((x) => ({ ...toCells(revealNote(base, x.label, data)), Score: "" })),
    ];
    if (!list.length) return;
    setBusy(true);
    try {
      const made = await addDrafts(file, list);
      made.forEach(putDraft);
      toast({
        text: `${made.length === 1 ? "A draft" : `${made.length} drafts`} started, under Drafts on the Notes tab.`,
        action: {
          label: "Undo",
          run: async () => {
            try {
              await deleteDrafts(file, made.map((d) => d.draftId), removeDraft);
              toast({ text: "Undone." });
            } catch (e) {
              toast({ text: describeError(e), error: true });
            }
          },
        },
      });
      go("notes");
    } catch (e) {
      toast({ text: describeError(e), error: true });
      setBusy(false);
    }
  }

  if (opened) {
    const n = opened.length + noteOnly.length;
    return (
      <>
        <a className="back" href={href("cellar")}>← Cellar</a>
        <h2 className="st-title">Opened</h2>
        <section className="card">
          {opened.map((w) => (
            <div key={w.wineId} className="ar-row">
              <span className="ar-name"><TypeDot type={w.type} /> {w.producer} {shortName(w)} {w.vintage ?? ""}</span>
            </div>
          ))}
          {noteOnly.map((x) => (
            <div key={x.key} className="ar-row">
              <span className="ar-name">{bottleTitle(x.label)} <span className="muted">· note only</span></span>
            </div>
          ))}
          <div className="actions">
            <button className="primary" disabled={busy} onClick={() => void startNotes(opened)}><Icon name="pen" /> Start {n === 1 ? "a note" : `${n} notes`}</button>
            <button disabled={busy} onClick={() => go("cellar")}>Done</button>
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      <a className="back" href={href("cellar")}>← Cellar</a>
      <h2 className="st-title">Open bottles</h2>

      {labelReaderOn() && (
        <div className="actions label-buttons">
          <button type="button" className="primary label-button" aria-expanded={photo} onClick={() => setPhoto((v) => !v)}>{photo ? "Close" : <><Icon name="camera" /> Bottles</>}</button>
        </div>
      )}
      {photo && (
        <section className="card st-find">
          <LabelFill onBottles={fromPhoto} />
        </section>
      )}

      {lines.map((l) => {
        const w = byId.get(l.wineId);
        if (!w) return null;
        const h = held.get(l.wineId);
        const stocked = LOCATIONS.filter((x) => at(w, x) > 0);
        const max = most(w, l.from, l.spot);
        return (
          <section key={l.key} className="card ob-line">
            <div className="ar-row ob-head">
              <span className="ar-name">
                <TypeDot type={w.type} /> <strong>{w.producer}</strong> {shortName(w)} {w.vintage ?? ""}
              </span>
              {l.seen !== undefined && <span className="ar-seen"><Icon name="camera" /> {l.seen}</span>}
              <button type="button" className="link" aria-label={`Leave out ${w.producer ?? ""} ${shortName(w)}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>✕</button>
            </div>
            {stocked.length > 1 ? (
              <div className="seg">
                {stocked.map((x) => (
                  <button
                    key={x}
                    className={x === l.from ? "on" : ""}
                    onClick={() => {
                      const spot = firstSpot(w, x);
                      setLine(l.key, { from: x, spot, n: Math.min(l.n, most(w, x, spot)) });
                    }}
                  >
                    {x} ({at(w, x)})
                  </button>
                ))}
              </div>
            ) : (
              <p className="muted small ob-from">From {l.from} ({at(w, l.from)})</p>
            )}
            <FromSpot w={w} loc={l.from} value={l.spot} onChange={(spot) => setLine(l.key, { spot, n: Math.min(l.n, most(w, l.from, spot)) })} />
            <div className="adj-row">
              <span>Bottles</span>
              <Stepper value={l.n} min={1} max={Math.max(1, max)} onChange={(n) => setLine(l.key, { n })} />
            </div>
            {h && (
              <div className="ob-for">
                <span className="muted small"><Icon name="lock" /> {h.total} of {w.qty} reserved</span>
                <div className="chips">
                  {h.by.map((b) => (
                    <button key={b.id} type="button" className={l.forId === b.id ? "chip-btn on" : "chip-btn"} onClick={() => setLine(l.key, { forId: b.id })}>
                      For {b.name}
                    </button>
                  ))}
                  <button type="button" className={l.forId === null ? "chip-btn on" : "chip-btn"} onClick={() => setLine(l.key, { forId: null })}>
                    Not for a tasting
                  </button>
                </div>
              </div>
            )}
          </section>
        );
      })}

      {extras.length > 0 && (
        <section className="card ar-order">
          <div className="ar-order-head">
            <strong>In the photo, not in your cellar</strong>
          </div>
          {extras.map((x) => (
            <div key={x.key} className="ar-row">
              <span className="ar-name">
                {bottleTitle(x.label)} <span className="muted">×{x.bottles}</span>
              </span>
              <button type="button" className={x.note ? "chip-btn on" : "chip-btn"} aria-pressed={x.note} onClick={() => setExtras((e) => e.map((y) => (y.key === x.key ? { ...y, note: !y.note } : y)))}>
                <Icon name="pen" /> Note only
              </button>
              <button type="button" className="link" aria-label={`Leave out ${bottleTitle(x.label)}`} onClick={() => setExtras((e) => e.filter((y) => y.key !== x.key))}>✕</button>
            </div>
          ))}
        </section>
      )}

      <section className="card">
        <WinePicker exclude={new Set(lines.map((l) => l.wineId))} onPick={(w) => add(w)} placeholder="Add a wine: search your cellar…" />
      </section>

      {(lines.length > 0 || noteOnly.length > 0) && (
        <section className="card">
          <label className="field">
            <span>Date</span>
            <input type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value || todayIso())} />
          </label>
          <label className="field">
            <span>Occasion or company (optional)</span>
            <input value={occasion} placeholder="e.g. Dinner with friends" onChange={(e) => setOccasion(e.target.value)} />
          </label>
        </section>
      )}

      {lines.length > 0 ? (
        <div className="save-bar">
          <button className="primary" disabled={busy} onClick={() => void open()}>
            {busy ? "Opening…" : <><Icon name="glass" /> Open {bottles(total)}</>}
          </button>
        </div>
      ) : noteOnly.length > 0 ? (
        <div className="save-bar">
          <button className="primary" disabled={busy} onClick={() => void startNotes([])}>
            <Icon name="pen" /> Start {noteOnly.length === 1 ? "a note" : `${noteOnly.length} notes`}
          </button>
        </div>
      ) : null}
    </>
  );
}
