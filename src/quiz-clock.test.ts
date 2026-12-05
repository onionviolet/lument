import { describe, expect, it } from "vitest";
import { clockText } from "./QuizClock";

describe("clockText", () => {
  it("keeps m:ss under an hour", () => {
    expect(clockText(0)).toBe("0:00");
    expect(clockText(65)).toBe("1:05");
    expect(clockText(3599)).toBe("59:59");
  });
  it("adds hours from one hour, so a three-hour exam reads 3:00:00", () => {
    expect(clockText(3600)).toBe("1:00:00");
    expect(clockText(3 * 3600)).toBe("3:00:00");
    expect(clockText(86399)).toBe("23:59:59");
  });
  it("shows whole days for a run resumed much later", () => {
    expect(clockText(86400)).toBe("1 day");
    expect(clockText(41114 * 60 + 7)).toBe("28 days");
  });
  it("never shows negative or fractional time", () => {
    expect(clockText(-5)).toBe("0:00");
    expect(clockText(59.9)).toBe("0:59");
  });
});
