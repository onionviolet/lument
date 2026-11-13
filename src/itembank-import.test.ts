import { gradeChoice } from "./assessment";
import { describe, expect, it } from "vitest";
import { blank } from "./model";
import { validateAssessmentWorkspace, validateBindings } from "./assessment";
import { importItembankBank, parseItembankBank } from "./itembank-import";

// Invented content in itembank's bank grammar.
const BANK = `# Fictional lab bank

Prose around the questions is ignored.

Q1. Which fact belongs in the spoken handover?   (difficulty: application)
[ID: abc123]
[OBJECTIVE: handover / spoken summary]

A) The full inventory
B) What changed during the shift
C) The page count
D) The roster

CORRECT: B

WHY BEST: The spoken part exists for change.
It wraps onto a second line.

KEY DISCRIMINATOR: Change versus standing condition.

DISTRACTOR ANALYSIS:
- A) Standing detail; correct only if the log were asked about.
- B) Correct: change is what the spoken summary is for.

Q2. Which two cost $5 and $10 respectively?
[TYPE: multi]
[SELECT: 2]
A) One
B) Two
C) Three
D) Four
E) Five
CORRECT: A, C

WHY BEST: Fixture.

Q3. Sort each action.
[TYPE: table]
[CATEGORIES: Online | Offline]
ROW) Call the physician :: Online
ROW) Follow the written protocol :: Offline

WHY BEST: Fixture.

Q4. Sort the tasks.
[TYPE: dnd]
[CATEGORIES: Direct | Readiness]
ITEM) Assess the airway :: Direct
ITEM) Check the kit :: Readiness

WHY BEST: Direct care touches the patient.

Q5. Order the steps.
[TYPE: build]
STEP) Train
STEP) Test
STEP) License

WHY BEST: Fixture.

Q6. Explain why.
[TYPE: short]
MODEL: because
RUBRIC:
- a claim
- another claim

Q7. Write a program.
[TYPE: check]
CASE) 5 7 :: 12

Q8. The invented flag is {{color}} with {{count}} stripes.
[TYPE: fill]
[FILL-LAYOUT: inline]
[FIELDS: [{"id":"color","label":"Flag color","kind":"text","accepted":["blue","azure"]},{"id":"count","label":"Stripe count","kind":"numeric","answer":"2.5"}]]
WHY BEST: Fixture.

Q9. How long is the invented rod?
[TYPE: fill]
[FIELDS: [{"id":"length","label":"Length","kind":"numeric","answer":"1","atol":"0.01","unit":"m","units":{"m":"1"}}]]
`;

describe("parseItembankBank", () => {
  const { items, skipped } = parseItembankBank(BANK, "lab.md");
  it("maps the gradable types and reports the rest", () => {
    expect(items.map((q) => q.format)).toEqual([
      "single-choice",
      "multiple-response",
      "options-table",
      "category-sort",
      "ordering",
      "short-answer",
      "cloze",
    ]);
    expect(skipped.map((s) => s.label)).toEqual(["Q7", "Q9"]);
    expect(skipped[1].reason).toMatch(/tolerance or unit/);
  });
  it("brings short items in as self-marked answers and fill items as blanks", () => {
    const short = items[5], fill = items[6];
    expect(short.options.map((o) => o.text)).toEqual(["a claim", "another claim"]);
    expect(short.explanation).toMatch(/^because/);
    expect(gradeChoice(short, ["My text", "#marked", ...short.key])).toBe(true);
    expect(fill.prompt).toBe("The invented flag is [Flag color] with [Stripe count] stripes.");
    expect(fill.rows!.map((r) => r.text)).toEqual(["Flag color", "Stripe count"]);
    const [color, count] = fill.rows!.map((r) => r.id);
    expect(gradeChoice(fill, [color + "=AZURE", count + "=2.50"])).toBe(true);
    expect(gradeChoice(fill, [color + "=red", count + "=2.5"])).toBe(false);
  });
  it("keeps keys, rationales, wrapped text and the supplied ID", () => {
    const q = items[0];
    expect(q.id).toBe("ib:abc123");
    expect(q.prompt).toBe("Which fact belongs in the spoken handover?");
    expect(q.key).toEqual(["ib:abc123:B"]);
    expect(q.options[1].rationale).toBe(
      "change is what the spoken summary is for.",
    );
    expect(q.explanation).toContain("It wraps onto a second line.");
    expect(q.explanation).toContain("Key discriminator: Change versus");
    expect(items[1].key).toHaveLength(2);
    expect(items[1].prompt).toContain("$5 and $10");
  });
  it("builds table, sort and ordering keys the grader expects", () => {
    expect(items[2].key).toHaveLength(2);
    expect(items[2].rows?.[0].text).toBe("Call the physician");
    expect(items[3].rows?.every((r) => r.rationale)).toBe(true);
    expect(items[4].key).toEqual(items[4].options.map((o) => o.id));
  });
  it("arrives as draft with its origin and a verbatim excerpt", () => {
    for (const q of items) {
      expect(q.meta?.status).toBe("draft");
      expect(q.meta?.origin?.file).toBe("lab.md");
      expect(BANK.includes(q.source.excerpt)).toBe(true);
    }
  });
  it("reports a broken item instead of failing the bank", () => {
    const r = parseItembankBank(
      "Q1. Bad\nA) x\nB) y\nCORRECT: Z\n\nQ2. Fine\nA) x\nB) y\nCORRECT: A\n",
      "b.md",
    );
    expect(r.items).toHaveLength(1);
    expect(r.skipped.map((s) => s.label)).toEqual(["Q1"]);
  });
});

describe("importItembankBank", () => {
  it("adds the bank as a source and the items as drafts, once", () => {
    const first = importItembankBank(blank(), BANK, "lab.md", 5);
    expect(first.added).toBe(7);
    expect(first.workspace.sources).toHaveLength(1);
    expect(first.workspace.questionCollections ?? []).toHaveLength(0);
    validateAssessmentWorkspace(first.workspace);
    const draft = JSON.parse(first.workspace.questionDrafts![0].body);
    validateBindings(first.workspace, { ...draft, items: draft.items });
    const again = importItembankBank(first.workspace, BANK, "lab.md", 6);
    expect(again.added).toBe(0);
    expect(again.workspace.sources).toHaveLength(1);
  });
  it("refuses a file with nothing convertible", () => {
    expect(() => importItembankBank(blank(), "just prose", "x.md")).toThrow(
      /No Qn/,
    );
    expect(() =>
      importItembankBank(blank(), "Q1. Why?\n[TYPE: short]\nMODEL: x\n", "x.md"),
    ).toThrow(/can be converted/);
  });
});
