import { describe, expect, it } from "vitest";
import {
  autoBackupDue,
  autoBackupEnabled,
  autoBackupName,
  setAutoBackup,
} from "./auto-backup";

const H = 3_600_000;
const memory = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  };
};

describe("automatic backup schedule", () => {
  it("tries again after a backup that left something out, but not at every check, and once a day while the same file is gone", () => {
    const due = (tried: { at: number; repeat: boolean }, now: number) => autoBackupDue({ enabled: true, folder: "/b", last: undefined, tried, now });
    expect(due({ at: 0, repeat: false }, 1 * H)).toBe(false);
    expect(due({ at: 0, repeat: false }, 6 * H)).toBe(true);
    expect(due({ at: 0, repeat: true }, 6 * H)).toBe(false);
    expect(due({ at: 0, repeat: true }, 24 * H)).toBe(true);
    expect(autoBackupDue({ enabled: true, folder: "/b", last: 5 * H, tried: { at: 0, repeat: false }, now: 7 * H })).toBe(false);
  });
  it("is off until switched on, and survives blocked storage", () => {
    const s = memory();
    expect(autoBackupEnabled(s)).toBe(false);
    setAutoBackup(true, s);
    expect(autoBackupEnabled(s)).toBe(true);
    setAutoBackup(false, s);
    expect(autoBackupEnabled(s)).toBe(false);
    const broken = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); } };
    expect(autoBackupEnabled(broken)).toBe(false);
    expect(() => setAutoBackup(true, broken)).not.toThrow();
  });

  it("needs the switch, a folder and no backup in progress", () => {
    const base = { enabled: true, folder: "/b", last: 0, now: 48 * H };
    expect(autoBackupDue(base)).toBe(true);
    expect(autoBackupDue({ ...base, enabled: false })).toBe(false);
    expect(autoBackupDue({ ...base, folder: null })).toBe(false);
    expect(autoBackupDue({ ...base, busy: true })).toBe(false);
  });

  it("waits a day after the last backup, from any route", () => {
    const base = { enabled: true, folder: "/b", now: 100 * H };
    expect(autoBackupDue({ ...base, last: 100 * H - 23 * H })).toBe(false);
    expect(autoBackupDue({ ...base, last: 100 * H - 24 * H })).toBe(true);
    expect(autoBackupDue({ ...base, last: undefined })).toBe(true);
  });

  it("names every backup uniquely and safely", () => {
    const a = autoBackupName(Date.UTC(2026, 10, 7, 12, 0, 0, 1));
    const b = autoBackupName(Date.UTC(2026, 10, 7, 12, 0, 0, 2));
    expect(a).toBe("lumen-auto-2026-11-07T12-00-00-001Z.lumen.zip");
    expect(a).not.toBe(b);
    expect(a).not.toMatch(/[/\\:]/);
  });
});
