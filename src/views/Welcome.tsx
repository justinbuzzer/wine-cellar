// The first screen for someone with no cellar yet: start a new one (a workbook in
// their own OneDrive) or pick the one they have. After a new cellar is made, three
// short welcome cards say what the app is for.

import { useState } from "react";
import type { DriveItem } from "../graph";
import { Icon, type IconName } from "../icons";
import { createCellar, localCurrency, type CellarSetup } from "../newcellar";
import { CURRENCIES } from "../prefs";
import { Modal } from "../ui";

const WELCOME_KEY = "wine-cellar.welcomeCards";
/** The welcome cards show once, after a new cellar is made on this device. */
export const startWelcomeCards = () => localStorage.setItem(WELCOME_KEY, "1");

const PLACES = [
  { on: "storeOn", name: "storeName", icon: "box", title: "A wine store", hint: "Boxes you rent, with a box map" },
  { on: "homeOn", name: "homeName", icon: "home", title: "At home", hint: "Racks, a fridge, a cupboard" },
] as const;

export default function Welcome({ results, onOpen }: { results: DriveItem[] | null; onOpen: (f: DriveItem, made: boolean) => void }) {
  const [step, setStep] = useState<"choose" | "pick" | "setup">("choose");
  const [s, setS] = useState<CellarSetup>(() => ({ storeOn: false, storeName: "Wine store", homeOn: true, homeName: "Home", currency: localCurrency() }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function make() {
    if (!s.storeOn && !s.homeOn) return setError("Choose at least one place.");
    setBusy(true);
    setError(null);
    try {
      onOpen(await createCellar(s), true);
    } catch (e) {
      setError(`Your cellar couldn't be made: ${e instanceof Error ? e.message : String(e)}. Try again.`);
      setBusy(false);
    }
  }

  if (step === "pick") {
    return (
      <section className="card welcome">
        <h2 className="welcome-title">Your workbook</h2>
        {results === null && <p className="muted">Looking in your OneDrive…</p>}
        {results?.length === 0 && <p>There's no cellar workbook in your OneDrive yet.</p>}
        <ul className="picklist">
          {results?.map((f) => (
            <li key={f.id}>
              <button onClick={() => onOpen(f, false)}>
                <strong>{f.name}</strong>
                <span className="muted">{decodeURIComponent(f.parentReference?.path?.replace("/drive/root:", "") || "/")}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="actions">
          {results?.length === 0 && <button className="primary" onClick={() => setStep("setup")}>Start a new cellar</button>}
          <button className="link" onClick={() => setStep("choose")}>Back</button>
        </div>
      </section>
    );
  }

  if (step === "setup") {
    return (
      <section className="card welcome">
        <h2 className="welcome-title">Where do you keep wine?</h2>
        {PLACES.map((p) => (
          <div key={p.on} className={`welcome-place${s[p.on] ? " on" : ""}`}>
            <label className="set-row switch">
              <span>
                <Icon name={p.icon} /> <strong>{p.title}</strong>
                <span className="muted small"> {p.hint}</span>
              </span>
              <input type="checkbox" checked={s[p.on]} onChange={(e) => setS({ ...s, [p.on]: e.target.checked })} />
            </label>
            {s[p.on] && (
              <label className="set-row">
                <span>Called</span>
                <input className="set-name" value={s[p.name]} maxLength={30} onChange={(e) => setS({ ...s, [p.name]: e.target.value })} aria-label={`${p.title}: name`} />
              </label>
            )}
          </div>
        ))}
        <label className="set-row">
          <span><Icon name="coin" /> Prices in</span>
          <select value={s.currency} onChange={(e) => setS({ ...s, currency: e.target.value })} aria-label="Currency">
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        {error && <p className="notice">{error}</p>}
        <div className="actions">
          <button className="primary" disabled={busy} onClick={() => void make()}>{busy ? "Making your cellar…" : "Make my cellar"}</button>
          <button className="link" disabled={busy} onClick={() => setStep("choose")}>Back</button>
        </div>
      </section>
    );
  }

  return (
    <section className="card welcome">
      <h2 className="welcome-title">Welcome</h2>
      <p className="muted">Your cellar lives in a spreadsheet in your own OneDrive. Only you can see it.</p>
      <div className="choice-list">
        <button type="button" className="choice pick" onClick={() => setStep("setup")}>
          <span><Icon name="box" /> Start a new cellar</span>
          <span className="muted small">Makes “Wine Cellar.xlsx” in Documents</span>
        </button>
        <button type="button" className="choice pick" onClick={() => setStep("pick")}>
          <span><Icon name="note" /> I already have one</span>
          <span className="muted small">Pick a workbook made by this app</span>
        </button>
      </div>
    </section>
  );
}

const CARDS: { icon: IconName; title: string; text: string }[] = [
  { icon: "box", title: "Your cellar", text: "Add the bottles you have now. Photograph them or type them in, and each wine gets a page showing where it is." },
  { icon: "pen", title: "Tasting notes", text: "Write a note while the wine's in the glass. Your best score shows on the wine's page." },
  { icon: "tag", title: "More when you want it", text: "Selling, blind tastings and more can be switched on in Settings › Your cellar. Settings › How do I…? has the answers." },
];

/** Three short cards, once, after a new cellar is made. */
export function WelcomeCards() {
  const [i, setI] = useState(() => (localStorage.getItem(WELCOME_KEY) ? 0 : -1));
  if (i < 0) return null;
  const done = () => {
    localStorage.removeItem(WELCOME_KEY);
    setI(-1);
  };
  const c = CARDS[i];
  const last = i === CARDS.length - 1;
  return (
    <Modal title={c.title} onClose={done}>
      <div className="welcome-card">
        <Icon name={c.icon} className="welcome-icon" />
        <p>{c.text}</p>
      </div>
      <div className="welcome-dots" aria-hidden="true">
        {CARDS.map((_, k) => <i key={k} className={k === i ? "on" : ""} />)}
      </div>
      <div className="actions">
        <button className="primary" onClick={() => (last ? done() : setI(i + 1))}>{last ? "Start" : "Next"}</button>
        {!last && <button className="link" onClick={done}>Skip</button>}
      </div>
    </Modal>
  );
}
