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
