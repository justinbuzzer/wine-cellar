// Settings › How do I…?: short answers to the things people look for, each one
// folded to its question. Extras that are switched off aren't mentioned.

import type { ReactNode } from "react";
import { activeLocations, bothPlaces, placeName } from "../locations";
import { href } from "../router";
import { useWorkbook } from "../store";

interface Answer {
  q: string;
  a: ReactNode;
}

export default function Help() {
  const { data } = useWorkbook();
  const ft = data.prefs.features;
  const places = activeLocations().map(placeName).join(" or ");
  const go = (to: string, text: string) => <a href={href(to)}>{text}</a>;

  const answers: (Answer | false)[] = [
    { q: "Add bottles I've bought", a: <>In the Cellar, tap <b>＋ Add</b>. Photograph the bottles or the invoice and the wines fill themselves in, or type them in. Bottles still on their way can be ticked <b>Not yet arrived</b>.</> },
    { q: "Mark bottles as arrived", a: <>When something is on its way, the Cellar shows a box button with how many. Tap it, tick what came, and choose where it goes. Only some of a wine came? Use − and + beside it: the rest stay on the way.</> },
    { q: "Open a bottle", a: <>On the wine's page, tap <b>Open a bottle</b>. To open several at once, tap the glass at the top of the Cellar (on a phone, the round button) and photograph them.</> },
    { q: "Write a tasting note", a: <>In Notes, tap the pen. After opening a bottle, the wine's page offers <b>Write a tasting note</b> with the wine filled in.</> },
    { q: "Pick several wines at once", a: <>In the Cellar, press and hold a wine until it's ticked, then tap others. A bar at the bottom offers what you can do with them.</> },
    { q: "Find where a bottle is", a: <>The wine's page lists where its bottles are ({places}). Tap <b>Map</b> to see the box or rack lit up.</> },
    { q: "Move bottles", a: <>On the wine's page, tap <b>⋯ More › Move</b>{bothPlaces() ? `, between boxes or from ${placeName("K Cellars")} to ${placeName("Home")}` : ""}. For several wines, press and hold them in the Cellar and tap <b>Move</b>.</> },
    { q: "A bottle isn't where the app says", a: <>On the wine's page, tap <b>Not here</b> beside the box and say what happened. If you can't find it, it stays in your count as not placed: when it turns up, tap <b>Place</b>.</> },
    { q: "Count one box", a: <>In the Cellar, tap the squares beside the search to see your boxes, tap the box, then <b>Count</b>. Change only what's different.</> },
    { q: "Set up my boxes or racks", a: <>{go("settings/storage", "Settings › Storage")}: say how many boxes or racks you have, and they appear on the map.</> },
    { q: "Rename a place, or change the currency", a: <>{go("settings/cellar", "Settings › Your cellar › Places and currency")}.</> },
    { q: "Turn on selling, blind tastings and more", a: <>{go("settings/cellar", "Settings › Your cellar › Features")}. Each switch shows or hides that part of the app.</> },
    ft.selling && { q: "Sell bottles", a: <>On the wine's page tap <b>Sell</b>, or tap the coin at the top of the Cellar. Sale lists are under Wine list › Sale lists; <b>Find</b> on a list shows which boxes its bottles are in.</> },
    ft.reserving && { q: "Hold bottles for a tasting", a: <>On the wine's page, tap <b>⋯ More › Reserve</b>. The tasting's page has a pull list to fetch them.</> },
    ft.blind && { q: "Taste blind", a: <>Start a note with the blind button beside the wine search. Fill in your guesses, tapping Sure beside any you're confident of, then reveal the wine later. The tasting's page shows how you did, under Blind results.</> },
    ft.stocktake && { q: "Count everything", a: <>{go("stocktake", "Stocktake")}, under Settings › Tools: count box by box, then review the differences.</> },
    ft.groupBuys && { q: "Split a purchase with friends", a: <>In <b>＋ Add</b>, switch on <b>Group Buy</b> and say who gets how many. The Group Buys tab tracks what's owed and handed over.</> },
    { q: "Where is my data?", a: <>In a spreadsheet in your own OneDrive ({data.file.name}). Only you can see it, and you can open it in Excel too. This device also keeps a copy so the app opens without a connection.</> },
    { q: "Go back to an earlier copy of my cellar", a: <>The app copies your spreadsheet once a week, into <b>Wine Cellar Backups</b> in your OneDrive. To use one, tap <b>Use a different workbook</b> in {go("settings/account", "Settings › Account")} and pick a dated copy, on each device you use.</> },
    { q: "Put the app on my phone's home screen", a: <>Open it in your phone's browser, then use the browser's <b>Add to Home Screen</b>. {go("settings/account", "Settings › Account")} shows how on that device, with an <b>Install app</b> button where the browser offers one.</> },
  ];

  return (
    <>
      <a className="back" href={href("settings")}>← Settings</a>
      <h2 className="st-title">How do I…?</h2>
      <section className="card help-list">
        {answers.filter((x): x is Answer => !!x).map((x) => (
          <details key={x.q} className="help-item">
            <summary>{x.q}</summary>
            <p>{x.a}</p>
          </details>
        ))}
      </section>
    </>
  );
}
