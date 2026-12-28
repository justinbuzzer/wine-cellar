// The dated copies of the workbook.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { backUp, backupDue, backupName, isBackupName, isBackupOf, listBackups, weeklyBackup } from "../src/backups";
import { config } from "../src/config";
import { cellarInOneDrive } from "./cellar";

let { drive, file } = {} as ReturnType<typeof cellarInOneDrive>;
beforeEach(() => {
  ({ drive, file } = cellarInOneDrive());
});
const copies = () => drive.in(config.backupFolder).map((f) => f.name);
const later = (days: number) => vi.setSystemTime(Date.now() + days * 86_400_000);
const changed = () => (file.modified = new Date().toISOString());
const NAME = "Wine Knowledge Bank v3 TEST";

describe("the weekly backup", () => {
  it("makes the first one straight away, with the workbook's own content", async () => {
    expect(await weeklyBackup(file)).toMatchObject({ name: `${NAME} 2026-06-15.xlsx` });
    expect(await drive.in(config.backupFolder)[0].content.text()).toBe(await file.content.text());
  });

  it("makes the next one after a week, not before", async () => {
    await weeklyBackup(file);
    later(6);
    changed();
    expect(await weeklyBackup(file)).toBeNull();
    later(1);
    expect(await weeklyBackup(file)).not.toBeNull();
    expect(copies()).toEqual([`${NAME} 2026-06-15.xlsx`, `${NAME} 2026-06-22.xlsx`]);
  });

  it("asks OneDrive nothing when this device knows it isn't due", async () => {
    await weeklyBackup(file);
    drive.requests = [];
    later(1);
    await weeklyBackup(file);
    expect(drive.requests).toEqual([]);
  });

  it("makes none while the workbook hasn't changed", async () => {
    await weeklyBackup(file);
    later(30);
    expect(await weeklyBackup(file)).toBeNull();
    changed();
    later(1);
    expect(await weeklyBackup(file)).not.toBeNull();
  });

  it("counts one made on another device", async () => {
    await weeklyBackup(file);
    localStorage.clear();
    later(2);
    changed();
    expect(await weeklyBackup(file)).toBeNull();
    expect(copies()).toHaveLength(1);
  });

  it("tries again next time if OneDrive fails", async () => {
    drive.fail(/PUT/, 500);
    await expect(weeklyBackup(file)).rejects.toThrow();
    expect(await weeklyBackup(file)).not.toBeNull();
  });
});

describe("Back up now", () => {
  it("never replaces an earlier copy from the same day", async () => {
    await backUp(file);
    await backUp(file);
    expect(copies()).toEqual([`${NAME} 2026-06-15.xlsx`, `${NAME} 2026-06-15 1.xlsx`]);
    expect((await listBackups(file)).map((b) => b.name)).toHaveLength(2);
  });

  it("doesn't save something that isn't a workbook", async () => {
    file.content = new Blob(["<html>Sign in</html>"]);
    await expect(backUp(file)).rejects.toThrow(/didn't send the workbook/);
    expect(copies()).toEqual([]);
  });

  it("never changes the workbook itself", async () => {
    const was = { ...file };
    await backUp(file);
    expect(file).toEqual(was);
    expect(drive.requests.filter((r) => !r.startsWith("GET"))).toEqual([expect.stringMatching(/^PUT .*Wine Cellar Backups TEST/)]);
  });
});

it("tells copies of this workbook from other files in the folder", () => {
  expect(backupName("Wine Cellar.xlsx", new Date(2026, 0, 5))).toBe("Wine Cellar 2026-01-05.xlsx");
  expect(isBackupOf("Wine Cellar 2026-01-05.xlsx", "Wine Cellar.xlsx")).toBe(true);
  expect(isBackupOf("Wine Cellar 2026-01-05 2.xlsx", "Wine Cellar.xlsx")).toBe(true);
  expect(isBackupOf("Wine Cellar 1 2026-01-05.xlsx", "Wine Cellar.xlsx")).toBe(false);
  expect(isBackupOf("Wine Cellar.xlsx", "Wine Cellar.xlsx")).toBe(false);
  expect(isBackupName("Wine Cellar 1.xlsx")).toBe(false);
});

it("is due a week after the last one, if anything changed", () => {
  const day = 86_400_000;
  expect(backupDue(null, 0, 10 * day)).toBe(true);
  expect(backupDue(3 * day, 5 * day, 9 * day)).toBe(false);
  expect(backupDue(3 * day, 5 * day, 10 * day)).toBe(true);
  expect(backupDue(3 * day, 2 * day, 10 * day)).toBe(false);
});
