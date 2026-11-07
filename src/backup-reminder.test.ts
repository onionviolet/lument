import { describe, expect, it } from "vitest";
import { blank } from "./model";
import {
  backupStatus,
  hasOwnContent,
  lastBackupAt,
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
