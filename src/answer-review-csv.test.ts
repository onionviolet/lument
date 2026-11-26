import { expect, it } from "vitest";
import { newItem, type AssessmentRun } from "./assessment";
import { answerReviewCsv, type AnswerReviewEntry } from "./answer-review-csv";
import { csvCell } from "./progress-report";
const source = { id: "s", title: 'Saved "source", title\r\nline', revision: "old-r1", page: 7, excerpt: "Frozen quote" };
const q = { ...newItem(source), id: "q", prompt: 'Frozen "question",\nsecond line', options: [{ id: "a", text: "Alpha", rationale: "Supported" }, { id: "b", text: 'Beta,\n"wrong"', rationale: "Wrong" }], key: ["a"] };
const run: AssessmentRun = { id: "r", collectionId: "c", title: "Saved quiz", mode: "test", items: [q], events: [], attemptIds: [], responses: {}, started: 1, submitted: 2 };
const entry = (patch: Partial<AnswerReviewEntry["line"]> = {}, response = ["b"], index = 23): AnswerReviewEntry => ({ line: { q, correct: false, answered: true, attemptId: "attempt", ...patch }, response, index });
it("exports escaped frozen text, readable answers and saved source revision/page with original question numbers", () => {
  const before = JSON.stringify(run);
  const csv = answerReviewCsv(run, [entry()]);
  expect(csv).toContain('24,"Frozen ""question"",\nsecond line",Incorrect,"Beta,\n""wrong""","Saved ""source"", title\r\nline",old-r1,7');
  expect(JSON.stringify(run)).toBe(before);
  expect(csvCell("only\rreturn")).toBe('"only\rreturn"');
});
it("separates pending, blank and unchecked without regrading saved correctness or exporting rubric keys", () => {
  const written = { ...q, format: "short-answer" as const, key: ["private-rubric-id"] };
  const rows = [entry({ correct: true }, ["b"], 0), entry({}, [], 1), entry({ attemptId: undefined }, ["b"], 2),
    entry({ q: written, attemptId: undefined, pending: true }, ['Literal **answer**\n"quoted"'], 3)];
  const csv = answerReviewCsv(run, rows);
  expect(csv).toContain(",Correct,");expect(csv).toContain(",Blank,");expect(csv).toContain(",Unchecked,");expect(csv).toContain(",Awaiting rubric mark,");
  expect(csv).toContain('"Literal **answer**\n""quoted"""');expect(csv).not.toContain("private-rubric-id");
});
it("handles an empty filtered result and refuses an unsubmitted practice or test", () => {
  expect(answerReviewCsv(run, [])).toBe("question_number,question_text,result,submitted_answer,source_title,source_revision,source_page\n");
  for (const mode of ["practice", "test"] as const) expect(() => answerReviewCsv({ ...run, mode, submitted: undefined }, [entry()])).toThrow("Submit the quiz");
});

it("reuses matrix and classification submitted-answer labels", () => {
  const matrix = { ...q, format: "matrix" as const, key: ["1", "2", "1", "0"], options: [] };
  const csv = answerReviewCsv(run, [entry({ q: matrix }, ["3", "4"])]);
  expect(csv).toContain(',"3, 4",');
  const table = { ...q, format: "options-table" as const, rows: [{ id: "row", text: "Saved row", rationale: "" }], key: ["row=a"] };
  expect(answerReviewCsv(run, [entry({ q: table }, ["row=b"])])).toContain('Saved row: Beta,');
});
