// What you see if a screen stops with an error, instead of a blank page. One guard
// sits inside the app (the tabs keep working, and opening another page clears it);
// another, in main.tsx, is around everything.

import { Component, type ErrorInfo, type ReactNode } from "react";
import { clearSnapshots } from "./offline";
import { BRAND } from "./brand";
import { BUILD } from "./update";

const CRASHED_KEY = "wine-cellar.crashedAt";
/** A second crash this soon means Reload didn't help, so clearing this device's copy is offered too. */
const AGAIN_MS = 10 * 60_000;

function crashedRecently(now: number): boolean {
  try {
    const last = Number(localStorage.getItem(CRASHED_KEY)) || 0;
    localStorage.setItem(CRASHED_KEY, String(now));
    return now - last < AGAIN_MS;
  } catch {
    return true; // can't tell: offer everything
  }
}

/** The screen's file couldn't be downloaded (not a fault in the screen itself). */
export const isDownloadError = (e: unknown): boolean =>
  e instanceof Error && /dynamically imported module|importing a module script|unable to preload/i.test(e.message);

/** Everything needed to find the fault, as text to copy. */
export function crashReport(e: unknown, screens: string, now = new Date()): string {
  const what = e instanceof Error ? e.stack || `${e.name}: ${e.message}` : String(e);
  // Some browsers leave the message out of the stack.
  const head = e instanceof Error && !what.includes(e.message) ? `${e.name}: ${e.message}\n` : "";
  return [
    `${BRAND} · ${BUILD}`,
    `Page: ${window.location.hash || "#/"}`,
    `When: ${now.toISOString()}`,
    `Device: ${navigator.userAgent}`,
    "",
    head + what,
    "",
    `Screens:${screens || " unknown"}`,
  ].join("\n");
}

interface Props {
  children: ReactNode;
  /** The page being shown: when it changes, the new page gets a fresh start. Left out: the guard around everything. */
  page?: string;
}

interface State {
  failed: boolean;
  error: unknown;
  screens: string;
  again: boolean;
  copied: boolean;
}

const FINE: State = { failed: false, error: null, screens: "", again: false, copied: false };

export class CrashGuard extends Component<Props, State> {
  state = FINE;

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { failed: true, error };
  }

  componentDidCatch(_error: unknown, info: ErrorInfo) {
    this.setState({ screens: info.componentStack ?? "", again: crashedRecently(Date.now()) });
  }

  componentDidUpdate(before: Props) {
    if (this.state.failed && before.page !== this.props.page) this.setState(FINE);
  }

  copy = async () => {
    try {
      await navigator.clipboard.writeText(crashReport(this.state.error, this.state.screens));
      this.setState({ copied: true });
    } catch {
      // No clipboard here: the details can still be selected by hand.
    }
  };

  startAfresh = async () => {
    await clearSnapshots();
    window.location.reload();
  };

  render() {
    const { failed, error, screens, again, copied } = this.state;
    if (!failed) return this.props.children;
    const whole = this.props.page === undefined;
    const card = (
      <section className="card error crash" role="alert">
        <h2>{isDownloadError(error) ? "This screen couldn't be downloaded" : whole ? "The app had to stop" : "This screen had to stop"}</h2>
        <p>
          {isDownloadError(error)
            ? "Check your connection, then reload."
            : whole
              ? "Your workbook is still in your OneDrive. Reload to carry on."
              : "The rest of the app still works. Reload to try this screen again."}
        </p>
        <div className="actions">
          <button className="primary" onClick={() => window.location.reload()}>Reload</button>
          <button onClick={() => void this.copy()}>{copied ? "Copied" : "Copy details"}</button>
          {again && <button onClick={() => void this.startAfresh()} title="Clears the copy saved on this device and reads your workbook again">Start afresh</button>}
        </div>
        <details>
          <summary>Details</summary>
          <pre>{crashReport(error, screens)}</pre>
        </details>
      </section>
    );
    return whole ? <div className="app"><main>{card}</main></div> : card;
  }
}
