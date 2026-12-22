import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { blank } from "./model";
import { answerRun, checkPractice, newItem, recordSourceReview, startRun, submitRun, validateItem, type AssessmentRun, type ChoiceItem } from "./assessment";
import { agentCheckedCount, isAgentChecked, stillAgentChecked } from "./agent-checked";
import ItemMetaEditor from "./ItemMetaEditor";
import QuizRunner from "./QuizRunner";

const source = { id: "s", revision: "r", title: "Synthetic colors", excerpt: "Red is warm; blue is cool." };
const base: ChoiceItem = {
  ...newItem(source), id: "q", prompt: "Which color is warm?",
  options: [
    { id: "red", text: "Red", rationale: "Red is warm." },
    { id: "blue", text: "Blue", rationale: "Blue is cool." },
  ], key: ["red"], explanation: "Use the passage's warm and cool groups.",
};
const agent = recordSourceReview({ ...base, meta: { keyOrigin: "agent" } }, "agent", "2026-12-21", "Matches the passage");
const confirmed: ChoiceItem = { ...agent, meta: { ...agent.meta, keyOrigin: "learner" } };
const noop = () => {};
const collection = (q: ChoiceItem) => ({ id: "c", title: "Synthetic", items: [q], updated: 1 });
function fixture(q: ChoiceItem, mode: AssessmentRun["mode"] = "practice") {
  const w = startRun({ ...blank(), questionCollections: [collection(q)] }, collection(q), mode, [q]);
  const id = w.assessmentRuns![0].id;
  return { w: answerRun(w, id, q.id, ["red"]), id };
}
const render = (w: ReturnType<typeof blank>, id: string, props: { compact?: boolean; reviewItemId?: string } = {}) =>
  renderToStaticMarkup(<QuizRunner w={w} runId={id} change={noop} openSource={noop} openRun={noop} exit={noop} {...props} />);
const labels = (html: string) => html.split(">AI-checked<").length - 1;

describe("AI-checked label", () => {
  it("counts only reviewed keys that an agent wrote and nobody confirmed", () => {
    const others: ChoiceItem[] = [confirmed, { ...base, meta: { keyOrigin: "printed" } }, base,
      { ...base, meta: { status: "draft", keyOrigin: "agent" } }];
    expect(isAgentChecked(agent)).toBe(true);
    expect(others.map(isAgentChecked)).toEqual([false, false, false, false]);
    expect(agentCheckedCount([agent, ...others])).toBe(1);
  });

  it.each([false, true])("shows once on the question card, before and after checking (compact: %s)", compact => {
    let { w, id } = fixture(agent);
    for (const checked of [false, true]) {
      if (checked) w = checkPractice(w, id, agent.id);
      const html = render(w, id, { compact });
      expect(labels(html)).toBe(1);
      expect(html).toContain('data-tip="An AI checked this answer against its source. You have not confirmed it."');
      // Browser proofs read the first badge on the card as the format.
      expect(html.slice(html.indexOf("quiz-card")).match(/class="badge"[^>]*>([^<]*)/)![1]).not.toBe("AI-checked");
    }
  });

  it("shows in answer review", () => {
    let { w, id } = fixture(agent, "test");
    w = submitRun(w, id);
    expect(labels(render(w, id, { reviewItemId: agent.id }))).toBe(1);
  });

  it.each([
    ["learner", confirmed],
    ["printed", { ...base, meta: { keyOrigin: "printed" as const } }],
    ["legacy", base],
  ])("stays off a %s key", (_name, q) => {
    const { w, id } = fixture(q);
    expect(labels(render(w, id))).toBe(0);
  });

  it("goes away once the learner confirms the key, including in a run already open", () => {
    expect(renderToStaticMarkup(<ItemMetaEditor q={agent} edit={noop} />)).toContain("I checked this key");
    validateItem(confirmed);
    const open = fixture(agent);
    const w = { ...open.w, questionCollections: [collection(confirmed)] };
    expect(labels(render(w, open.id))).toBe(0);
    const fresh = fixture(w.questionCollections![0].items[0]);
    expect(labels(render(fresh.w, fresh.id))).toBe(0);
    expect(renderToStaticMarkup(<ItemMetaEditor q={confirmed} edit={noop} />)).not.toContain("I checked this key");
  });

  it("keeps the label on an old snapshot when the confirmed question has since changed", () => {
    expect(stillAgentChecked(agent, { ...confirmed, key: ["blue"] })).toBe(true);
    expect(stillAgentChecked(agent)).toBe(true);
  });
});
