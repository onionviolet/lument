import type { AssessmentRun } from "./assessment";
import type { RunLine } from "./emt";
import { FORMATS } from "./formats";
import { csvCell } from "./progress-report";
export interface AnswerReviewEntry { line: RunLine; index: number; response: string[] }
export function answerReviewCsv(run: AssessmentRun, entries: readonly AnswerReviewEntry[]) {
  if (run.submitted === undefined) throw new Error("Submit the quiz before exporting its answer review.");
  const rows = entries.map(({ line, index, response }) => {
    const q = line.q;
    // Match the submitted-answer view: learner-written responses stay literal;
    // structured/choice responses use their existing format-specific labels.
    const literal = ["short-answer", "fill-blank", "exact-text", "polynomial", "numeric", "number-line"].includes(q.format);
    const answer = (literal ? response.slice(0, 1) : FORMATS[q.format].lines(q, response)).join("\n");
    const blank = q.format === "short-answer" ? !response[0]?.trim() : !response.some(value => value.trim());
    const result = line.pending ? "Awaiting rubric mark" : blank ? "Blank" : !line.attemptId ? "Unchecked" : line.correct ? "Correct" : "Incorrect";
    return [index + 1, q.prompt, result, answer, q.source.title, q.source.revision, q.source.page].map(csvCell).join(",");
  });
  return ["question_number,question_text,result,submitted_answer,source_title,source_revision,source_page", ...rows].join("\n") + "\n";
}
