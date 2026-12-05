// For a friend whose Microsoft account isn't on the label reader's list yet: the
// camera buttons are hidden, and this card shows the ID to send to the owner.

import { useState } from "react";
import { Icon } from "../icons";
import { useReaderBlockedId } from "../label";

const HIDE_KEY = "wine-cellar.readerOffHidden";

/** Shows nothing unless reading labels is off for this account. */
export default function ReaderOff({ dismissible = false, plain = false }: { dismissible?: boolean; plain?: boolean }) {
  const id = useReaderBlockedId();
  const [hidden, setHidden] = useState(() => dismissible && !!localStorage.getItem(HIDE_KEY));
  const [copied, setCopied] = useState(false);
  if (!id || hidden) return null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(id!);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard (an old browser or an http page): the ID is selectable.
    }
  }

  return (
    <section className={plain ? "reader-off plain" : "card reader-off"}>
      <div className="reader-off-head">
        <Icon name="camera" />
        <strong>Reading labels isn't on for you yet</strong>
        {dismissible && (
          <button type="button" className="link" aria-label="Hide" onClick={() => { localStorage.setItem(HIDE_KEY, "1"); setHidden(true); }}>✕</button>
        )}
      </div>
      <p className="muted small">Send this ID to whoever shared the app with you. Until then, type wines in.</p>
      <div className="reader-off-id">
        <code>{id}</code>
        <button type="button" className="small" onClick={() => void copy()}>{copied ? "Copied ✓" : "Copy my ID"}</button>
      </div>
    </section>
  );
}
