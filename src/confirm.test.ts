import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { askConfirm } from "./confirm";

describe("confirmation", () => {
  it("never relies on window.confirm, which the desktop WebView answers at once", () => {
    const offenders = readdirSync("src")
      .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f) && f !== "confirm.tsx")
      .filter((f) => /(^|[^\w.])confirm\(|window\.confirm/.test(readFileSync(`src/${f}`, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("answers no when no dialog host is mounted", async () => {
    await expect(askConfirm("Delete?")).resolves.toBe(false);
  });
});
