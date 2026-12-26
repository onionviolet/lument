import { describe, expect, it } from "vitest";
import { blank } from "./model";
import {
  backupStatus,
  hasOwnContent,
  lastBackupAt,
  partialBackup,
  recordBackup,
  STALE_DAYS,
} from "./backup-reminder";

const memory = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  };
};
const DAY = 86_400_000;
const withSource = () => ({
  ...blank(),
  sources: [{ id: "s" } as never],
});

describe("backup reminder", () => {
  it("round-trips the last backup time and ignores junk", () => {
    const s = memory();
    expect(lastBackupAt(s)).toBeUndefined();
    recordBackup(1234, s);
    expect(lastBackupAt(s)).toBe(1234);
    s.setItem("lumen.lastBackup.v1", "not a number");
    expect(lastBackupAt(s)).toBeUndefined();
  });

  it("doesn't count a backup that left something out as the last backup", () => {
    const s = memory(), w = withSource(), now = 100 * DAY;
    recordBackup(now - 3 * DAY, s); recordBackup(now, s, ["a"]);
    expect(lastBackupAt(s)).toBe(now - 3 * DAY);
    expect(backupStatus(w, now, lastBackupAt(s), partialBackup(s))).toEqual({ stale: false, label: "Last backup today left out 1 file. The last complete one was 3 days ago" });
    expect(backupStatus(w, now, undefined, partialBackup(s))).toEqual({ stale: true, label: "Last backup today left out 1 file. No complete backup recorded from this device yet" });
    recordBackup(now + 1, s);
    expect(backupStatus(w, now + 1, lastBackupAt(s), partialBackup(s)).label).toBe("Last backup today");
  });

  it("doesn't count an unconfirmed download, and rests the reminder for a day", () => {
    const s = memory(), w = withSource(), now = 100 * DAY;
    recordBackup(now, s, [], "unconfirmed");
    expect(lastBackupAt(s)).toBeUndefined();
    expect(backupStatus(w, now, undefined, partialBackup(s))).toEqual({ stale: false, label: "Backup download started today, but Lumen can't tell whether the file was kept. No complete backup recorded from this device yet" });
    expect(backupStatus(w, now + DAY, undefined, partialBackup(s)).stale).toBe(true);
  });

  it("survives blocked storage", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(() => recordBackup(1, broken)).not.toThrow();
    expect(lastBackupAt(broken)).toBeUndefined();
  });

  it("stays quiet when there is nothing of the learner's own to lose", () => {
    const w = blank();
    expect(hasOwnContent(w)).toBe(false);
    expect(backupStatus(w, 10 * DAY, undefined).stale).toBe(false);
  });

  it("asks for a first backup once there is content", () => {
    const st = backupStatus(withSource(), 10 * DAY, undefined);
    expect(st.stale).toBe(true);
    expect(st.label).toMatch(/No backup recorded/);
  });

  it("is quiet for a fresh backup and nudges at the threshold", () => {
    const w = withSource();
    const now = 100 * DAY;
    expect(backupStatus(w, now, now - 2 * DAY)).toEqual({
      stale: false,
      label: "Last backup 2 days ago",
    });
    expect(backupStatus(w, now, now).label).toBe("Last backup today");
    expect(backupStatus(w, now, now - (STALE_DAYS - 1) * DAY).stale).toBe(false);
    expect(backupStatus(w, now, now - STALE_DAYS * DAY).stale).toBe(true);
    expect(backupStatus(w, now, now - DAY).label).toBe("Last backup 1 day ago");
  });
});
