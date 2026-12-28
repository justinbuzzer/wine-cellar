// Backups on screen: the weekly one, made quietly once the workbook has been read,
// and the row in Settings › Account.

import { useEffect, useRef, useState } from "react";
import { backUp, listBackups, onBackup, weeklyBackup } from "../backups";
import { config } from "../config";
import { itemAt } from "../graph";
import { isOfflineError } from "../offline";
import { describeError, useSyncInfo, useWorkbook } from "../store";
import { useToast } from "../ui";

/** After a failed try, wait before the next, so it isn't said again each time the app is opened. */
const TRY_AGAIN_MS = 60 * 60_000;

export function WeeklyBackup() {
  const { data } = useWorkbook();
  const { syncedAt } = useSyncInfo();
  const toast = useToast();
  const { id, name } = data.file;
  const ready = syncedAt !== null && (data.wines.length > 0 || data.tastings.length > 0);
  const busy = useRef(false);
  const notBefore = useRef(0);

  useEffect(() => {
    if (!ready) return;
    const check = () => {
      if (busy.current || document.visibilityState !== "visible" || Date.now() < notBefore.current) return;
      busy.current = true;
      weeklyBackup({ id, name })
        .catch((e) => {
          notBefore.current = Date.now() + TRY_AGAIN_MS;
          if (!isOfflineError(e)) toast({ text: `This week's backup couldn't be made: ${describeError(e)}`, error: true });
        })
        .finally(() => {
          busy.current = false;
        });
    };
    check();
    // On a phone the app can stay open for weeks without starting again.
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [ready, id, name, toast]);
  return null;
}

const when = (t: number) => new Date(t).toLocaleString("en-SG", { day: "numeric", month: "short", year: "numeric" });

export function BackupRow() {
  const { data } = useWorkbook();
  const toast = useToast();
  const { id, name } = data.file;
  const [last, setLast] = useState<number | null | undefined>(undefined);
  const [link, setLink] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  // One made while this is on screen, by the button or the weekly one.
  const [made, setMade] = useState<number | null>(null);
  useEffect(() => onBackup(setMade), []);

  useEffect(() => {
    let gone = false;
    Promise.all([listBackups({ name }), itemAt(config.backupFolder)])
      .then(([copies, folder]) => {
        if (gone) return;
        setLast(copies[0]?.at ?? made);
        setLink(folder?.webUrl ?? null);
        setFailed(false);
      })
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
    };
  }, [name, made]);

  const now = async () => {
    setBusy(true);
    try {
      const copy = await backUp({ id });
      toast({ text: `Backed up as ${copy.name}.` });
    } catch (e) {
      toast({ text: `The backup couldn't be made: ${describeError(e)}`, error: true });
    } finally {
      setBusy(false);
    }
  };

  const text = failed ? "Couldn't check" : last === undefined ? "…" : last === null ? "None yet" : when(last);
  return (
    <div className="set-row">
      <span>Last backup</span>
      <span className="set-backup">
        {link && last ? <a className="small" href={link} target="_blank" rel="noreferrer">{text} →</a> : <span className="muted small">{text}</span>}
        <button className="small" disabled={busy} onClick={() => void now()}>{busy ? "Backing up…" : "Back up now"}</button>
      </span>
    </div>
  );
}
