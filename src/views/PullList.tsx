// A tasting's pull list: the bottles still held for it, by where they are (K
// Cellars boxes, Home racks, not arrived yet), to tick off as you fetch them.
// "Bring home" moves the ticked K Cellars bottles to Home in one go. The ticks and
// any box you picked instead are kept on this device only.

import { isActive, placeName } from "../locations";
import { Icon } from "../icons";
import { useMemo, useState } from "react";
import { shortName, type Wine } from "../data";
import { moveBottles, type Move } from "../inventory";
import { pullKey, pullList, pullText, type PullGroup } from "../lineupmodel";
import { tastingDay, tastingTitle, type Reservation } from "../reservemodel";
import { href } from "../router";
import { boxColour, sourceKey, spotName } from "../spots";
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

const groupName = (g: PullGroup) => (g.spot === null ? "Not placed" : <><Icon name={g.loc === "Home" ? "home" : "box"} /> {spotName(g.spot)}</>);

export default function PullList({ t }: { t: Reservation }) {
  const { data, putWine } = useWorkbook();
  const toast = useToast();
  const [state, setState] = useState<PullState>(() => loadPull(t.id));
  const [busy, setBusy] = useState(false);
  const wineById = useMemo(() => new Map(data.wines.map((w) => [w.wineId ?? "", w])), [data.wines]);
  const groups = useMemo(() => pullList(t, wineById, state.picks), [t, wineById, state.picks]);
  // Boxes numbered in the list's order, so the map and the list match.
  const placed = groups.filter((g) => g.loc !== "nya" && g.spot !== null).map((g, i) => ({ g, n: i + 1 }));
  const numberOf = new Map(placed.map((p) => [p.g, p.n] as const));
  const update = (s: PullState) => {
    setState(s);
    savePull(t.id, s);
  };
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
    const text = pullText(t, groups, t.date ? tastingDay(t.date) : "");
    try {
      await navigator.clipboard.writeText(text);
      toast({ text: "Pull list copied." });
    } catch {
      toast({ text: "Couldn't copy here. Try again from the app on your phone.", error: true });
    }
  }

  const title = (w: Wine) => (
    <>
      <TypeDot type={w.type} /> <strong>{w.producer}</strong> {shortName(w)} <span className="muted">{w.vintage ?? ""}</span>
    </>
  );

  return (
    <>
      <a className="back" href={href(`reserved/${encodeURIComponent(t.id)}`)}>← {tastingTitle(t)}</a>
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
              {g.items.map((i) => {
                const on = ticked.has(i.key);
                const other = i.others[0];
                return (
                  <div key={i.key} className="pl-row">
                    {g.loc === "nya" ? (
                      <span className="pl-item muted">
                        <span>{title(i.wine)}</span>
                        <span className="pl-n">×{i.n}</span>
                      </span>
                    ) : (
                      <button type="button" className={`rs-pick pl-item${on ? " on" : ""}`} aria-pressed={on} onClick={() => toggle(i.key)}>
                        <span className={`rs-check${on ? " on" : ""}`} aria-hidden>{on ? "✓" : ""}</span>
                        <span className="rs-pick-text"><span>{title(i.wine)}</span></span>
                        <span className="pl-n">×{i.n}</span>
                      </button>
                    )}
                    {other && g.loc !== "nya" && (
                      <button
                        type="button"
                        className="link small pl-other"
                        title="Take it from there instead"
                        onClick={() => update({ ...state, picks: { ...state.picks, [i.wine.wineId ?? ""]: sourceKey(other) } })}
                      >
                        or {placeName(other.loc as Location)} · {spotName(other.spot)}
                      </button>
                    )}
                  </div>
                );
              })}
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
