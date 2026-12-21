import { expect, it } from "vitest";
import { guideSheetProblems, importGuide } from "./guide";
import { blank } from "./model";
import { noteSheet } from "./note-guide";

const note = `# Loops and recursion (made up)

## Running total
Fill in the values after each pass.

\`\`\`python
total = 0
for i in range(1, 4):
    total += i
\`\`\`

| Pass | i | total |
|---|---|---|
| 1 | 1 | 1 |
| 2 | 2 | 3 |

### Why
Each pass adds i to the previous total.

## What does it print
\`\`\`python
print("a" * 3)
\`\`\`
### Output
\`\`\`
aaa
\`\`\`

## Reverse a list
Write a function that reverses a list without slicing.

### Answer
\`\`\`python
def reverse(xs):
    out = []
    while xs:
        out.append(xs.pop())
    return out
\`\`\`
### Check
- Uses a loop
- Returns a list
`;

it("turns a note into a traceable, predictable and self-marked guide", () => {
  const sheet = noteSheet("loops.md", note);
  expect(guideSheetProblems(sheet)).toEqual([]);
  const [trace, output, write] = sheet.questions;
  expect(trace.table?.rows).toEqual([["1", { ask: "1" }, { ask: "1" }], ["2", { ask: "2" }, { ask: "3" }]]);
  expect(trace.steps).toEqual(["Pass 1: i = 1, total = 1", "Pass 2: i = 2, total = 3", "Each pass adds i to the previous total."]);
  expect(output.predict?.expected).toBe("aaa");
  expect(write.modelAnswer?.text).toContain("    out = []");
  expect(write.modelAnswer?.checklist).toEqual(["Uses a loop", "Returns a list"]);
});

it("keeps item ids across edits so a changed note is a new revision of the same guide", () => {
  const first = importGuide(blank(), noteSheet("loops.md", note));
  const next = importGuide(first.workspace, noteSheet("loops.md", note.replace("without slicing", "without slicing or reversed()")));
  expect(next.status).toBe("revised");
  expect(next.guideId).toBe(first.guideId);
  expect(next.diff).toEqual({ added: [], changed: [next.workspace.guides![0].revisions[1].sheet.questions[2].id], removed: [] });
});

it("says which item is wrong and how", () => {
  expect(() => noteSheet("a.md", "## Empty\nNo answer.")).toThrow(/"Empty": give exactly one/);
  expect(() => noteSheet("a.md", "## T\n| a | b |\n|---|---|\n| 1 | 2 |")).toThrow(/put the code/);
  expect(() => noteSheet("a.md", "no headings")).toThrow(/## heading/);
});

it("keeps two different notes with one file name apart", () => {
  expect(noteSheet("week1.md", note).id).not.toBe(noteSheet("week1.md", note.replace("# Loops and recursion", "# Trees")).id);
});
