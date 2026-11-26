import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ReviewedTopics, { reviewedTopicPage } from "./ReviewedTopics";
it("searches reviewed topic names case-insensitively and keeps larger libraries browsable in bounded pages", () => {
  const rows = Array.from({ length: 25 }, (_, i) => ({ key: `topic-${i}`, label: `Synthetic topic ${i + 1}`, items: 5, tried: 3, missed: 1 }));
  const before = JSON.stringify(rows);
  expect(reviewedTopicPage(rows, " SYNTHETIC TOPIC 24 ")).toMatchObject({ total: 1, first: 0, rows: [rows[23]] });
  const all = [0, 1, 2].flatMap(page => {
    const result = reviewedTopicPage(rows, "", page);
    expect(result.rows.length).toBeLessThanOrEqual(10);
    return result.rows.map(row => row.key);
  });
  expect(new Set(all).size).toBe(25);
  expect(reviewedTopicPage(rows, "missing", 2)).toEqual({ total: 0, first: 0, rows: [] });
  expect(reviewedTopicPage(rows, "", 999).first).toBe(20);
  expect(JSON.stringify(rows)).toBe(before);
});
it("keeps the optional topic browser collapsed until requested", () => {
  const html = renderToStaticMarkup(<ReviewedTopics rows={[{ key: "one", label: "Synthetic", items: 2, tried: 1, missed: 1 }]} choose={() => {}} />);
  expect(html).toContain("Browse reviewed topics (1)");
  expect(html).not.toContain('aria-label="Reviewed topics"');
  expect(html).not.toContain("<details open");
});
