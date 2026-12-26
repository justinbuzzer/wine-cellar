// A tasting's pull list: the bottles still held for it, by where they are (K
// Cellars boxes, Home racks, not arrived yet), to tick off as you fetch them.
// "Bring home" moves the ticked K Cellars bottles to Home in one go. The ticks and
// any box you picked instead are kept on this device only.

import { isActive, placeName } from "../locations";
import { Icon } from "../icons";
import { useMemo, useState } from "react";
import { shortName } from "../data";
import { moveBottles, type Move } from "../inventory";
import { pullKey, pullList, pullText, type PullGroup, type PullItem } from "../lineupmodel";
import { tastingDay, tastingTitle, type Occasion } from "../reservemodel";
import { href } from "../router";
import { boxColour, sourceKey, spotName, type Source } from "../spots";
import BoxMap from "./BoxMap";
import type { Location } from "../locations";
import { describeError, useWorkbook } from "../store";
import { bottles, TypeDot, useToast } from "../ui";

export interface PullState {
  /** Ticked: "WineID|loc|spot". */
  ticks: string[];
  /** Where you chose to take a wine from instead: WineID → "loc|spot". */
  picks: Record<string, string>;
}

const keyOf = (id: string) => `rs-pull-${id}`;

export function loadPull(id: string): PullState {
  try {
    const v = JSON.parse(localStorage.getItem(keyOf(id)) ?? "null");
    if (v && Array.isArray(v.ticks) && v.picks && typeof v.picks === "object") return v;
  } catch {
    // Nothing saved, or storage is off.
  }
  return { ticks: [], picks: {} };
}

function savePull(id: string, s: PullState): void {
  try {
    localStorage.setItem(keyOf(id), JSON.stringify(s));
  } catch {
    // Storage is off: the ticks last until you leave the page.
  }
}

/** The ticks and picked places for a pull list or sale list, kept on this device (an unsaved list's aren't). */
export function usePull(id: string | null): [PullState, (s: PullState) => void] {
  const [state, setState] = useState<PullState>(() => (id ? loadPull(id) : { ticks: [], picks: {} }));
  return [
    state,
    (s) => {
      setState(s);
      if (id) savePull(id, s);
    },
  ];
}

/** One wine to fetch: tap to tick it, or take it from another place instead. No `onToggle`: just listed. */
export function PullRow({ item: i, on, onToggle, others, onTake }: {
  item: PullItem;
  on?: boolean;
  onToggle?: () => void;
  others?: Source[];
  onTake?: (s: Source) => void;
}) {
  const w = i.wine;
  const title = (
    <span>
      <TypeDot type={w.type} /> <strong>{w.producer}</strong> {shortName(w)} <span className="muted">{w.vintage ?? ""}</span>
    </span>
  );
  return (
    <div className="pl-row">
      {onToggle ? (
        <button type="button" className={`rs-pick pl-item${on ? " on" : ""}`} aria-pressed={!!on} onClick={onToggle}>
          <span className={`rs-check${on ? " on" : ""}`} aria-hidden>{on ? "✓" : ""}</span>
          <span className="rs-pick-text">{title}</span>
          <span className="pl-n">×{i.n}</span>
        </button>
      ) : (
        <span className="pl-item muted">
          {title}
          <span className="pl-n">×{i.n}</span>
        </span>
      )}
      {onTake && others?.map((s) => (
        <button key={sourceKey(s)} type="button" className="link small pl-other" title="Take it from there instead" onClick={() => onTake(s)}>
          or {placeName(s.loc)} · {spotName(s.spot)}
        </button>
      ))}
    </div>
  );
}

const groupName = (g: PullGroup) => (g.spot === null ? "Not placed" : <><Icon name={g.loc === "Home" ? "home" : "box"} /> {spotName(g.spot)}</>);

export default function PullList({ t }: { t: Occasion }) {
  const { data, putWine } = useWorkbook();
  const toast = useToast();
  const [state, update] = usePull(t.id);
  const [busy, setBusy] = useState(false);
  const wineById = useMemo(() => new Map(data.wines.map((w) => [w.wineId ?? "", w])), [data.wines]);
  const groups = useMemo(() => pullList(t, wineById, state.picks), [t, wineById, state.picks]);
  // Boxes numbered in the list's order, so the map and the list match.
  const placed = groups.filter((g) => g.loc !== "nya" && g.spot !== null).map((g, i) => ({ g, n: i + 1 }));
  const numberOf = new Map(placed.map((p) => [p.g, p.n] as const));
  const ticked = new Set(state.ticks);
  const items = groups.filter((g) => g.loc !== "nya").flatMap((g) => g.items);
  const done = items.filter((i) => ticked.has(i.key)).reduce((s, i) => s + i.n, 0);
  const all = items.reduce((s, i) => s + i.n, 0);
  const toBring = groups.filter((g) => g.loc === "K Cellars").flatMap((g) => g.items).filter((i) => ticked.has(i.key));
  const nBring = toBring.reduce((s, i) => s + i.n, 0);
  const toggle = (key: string) => update({ ...state, ticks: ticked.has(key) ? state.ticks.filter((k) => k !== key) : [...state.ticks, key] });

  async function bringHome() {
    const moves: Move[] = toBring.map((i) => ({
      wineId: i.wine.wineId ?? "",
      from: { loc: "K Cellars", spot: i.from.spot },
      to: { loc: "Home", spot: null },
      n: i.n,
    }));
    setBusy(true);
    try {
      const ws = await moveBottles(data.file.id, moves);
      ws.forEach(putWine);
      // They're ticked at Home now, and come from there.
      const before = state;
      const picks = { ...state.picks };
      for (const m of moves) delete picks[m.wineId];
      update({ ticks: [...state.ticks.filter((k) => !toBring.some((i) => i.key === k)), ...moves.map((m) => pullKey(m.wineId, { loc: "Home", spot: null }))], picks });
      toast({
        text: `Brought ${bottles(nBring)} home.`,
        action: {
          label: "Undo",
          run: async () => {
            try {
              const back = await moveBottles(data.file.id, moves.map((m) => ({ ...m, from: m.to, to: m.from })));
              back.forEach(putWine);
              update(before);
              toast({ text: "Undone." });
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

  async function copy() {
    const text = pullText([t.name || "Tasting", t.date ? tastingDay(t.date) : ""].filter(Boolean).join(" · "), groups);
    try {
      await navigator.clipboard.writeText(text);
      toast({ text: "Pull list copied." });
    } catch {
      toast({ text: "Couldn't copy here. Try again from the app on your phone.", error: true });
    }
  }

  return (
    <>
      <a className="back" href={href(`tastings/${encodeURIComponent(t.id)}`)}>← {tastingTitle(t)}</a>
      <div className="card-head">
        <div>
          <h2 className="st-title"><Icon name="box" /> Pull list</h2>
          <span className="muted small">{all ? `${done} of ${all} ticked` : "Nothing left to pull"}</span>
        </div>
      </div>
      {groups.length === 0 ? (
        <section className="card">
          <p className="muted">Every bottle for this tasting has been opened.</p>
        </section>
      ) : (
        <>
        {(["K Cellars", "Home"] as Location[]).map((l) => (
          <BoxMap key={l} layout={data.layout} loc={l} lit={placed.filter((p) => p.g.loc === l).map((p) => ({ spot: p.g.spot!, label: String(p.n) }))} />
        ))}
        <section className="card pl-list">
          {groups.map((g, k) => (
            <div key={`${g.loc}-${g.spot}`} className="pl-group">
              {(k === 0 || groups[k - 1].loc !== g.loc) && <h3 className="pl-loc">{g.loc === "nya" ? <><Icon name="truck" /> Not arrived yet</> : g.loc}</h3>}
              {g.loc !== "nya" && (
                <div className="pl-box">
                  {numberOf.get(g) !== undefined && <span className="bmap-num">{numberOf.get(g)}</span>}
                  {g.loc === "K Cellars" && boxColour(data.layout, g.spot) && <i className={`paint-dot bx-${boxColour(data.layout, g.spot)}`} aria-hidden="true" />}
                  {groupName(g)}
                </div>
              )}
              {g.items.map((i) => (
                <PullRow
                  key={i.key}
                  item={i}
                  on={ticked.has(i.key)}
                  onToggle={g.loc === "nya" ? undefined : () => toggle(i.key)}
                  others={i.others.slice(0, 1)}
                  onTake={(s) => update({ ...state, picks: { ...state.picks, [i.wine.wineId ?? ""]: sourceKey(s) } })}
                />
              ))}
            </div>
          ))}
          <div className="actions rs-actions">
            <button type="button" disabled={busy} onClick={() => void copy()}><Icon name="clipboard" /> Copy list</button>
            {nBring > 0 && isActive("Home") && (
              <button type="button" className="primary" disabled={busy} onClick={() => void bringHome()}>
                {busy ? "Moving…" : <><Icon name="home" /> Bring {bottles(nBring)} to {placeName("Home")}</>}
              </button>
            )}
          </div>
        </section>
        </>
      )}
    </>
  );
}
