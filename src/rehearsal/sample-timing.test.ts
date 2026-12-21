import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { prepareRevision } from "./course-file";
import { sampleTimingUpdate } from "./sample-timing";
import manifest from "../../studio/examples/rehearsal/study-lab.course.json";

it("adds only missing sample times and never overwrites a learner's revised question", async () => {
  const files = ["train-station.md", "tickets.md", "dispatch-handoff.md"];
  const { file } = await prepareRevision(manifest, Object.fromEntries(files.map(name =>
    [name, readFileSync(new URL("../../studio/examples/rehearsal/" + name, import.meta.url), "utf8")])));
  const saved = structuredClone(file);
  const lesson = saved.lessons.find(l => l.id === "timing");
  if (lesson?.kind !== "choice") throw Error("Timing lesson missing");
  const questions = lesson.questions;
  for (const q of questions.slice(0, 6)) delete q.timing;
  questions[0].options.reverse();
  questions[0].options[0].rationale = "My own note.";
  questions[1].key = "jiu";
  questions[2].prompt += " Another condition.";
  questions[3].options[0].label = "My own choice";
  questions[4].options[0].setting = 1;
  questions[5].options.pop();
  questions[6].timing!.later = "12:00";
  const expected = structuredClone(saved);
  const edited = expected.lessons.find(l => l.id === "timing");
  if (edited?.kind !== "choice") throw Error("Timing lesson missing");
  edited.questions[0].timing = { earlier: "08:00", actual: "09:00", later: "10:00" };
  expect(sampleTimingUpdate(saved, file)).toEqual({ count: 1, file: expected });
  expect(questions[0].timing).toBeUndefined();
  expect(sampleTimingUpdate(expected, file)).toBeUndefined();
  expect(sampleTimingUpdate({ ...saved, provenance: "authored" }, file)).toBeUndefined();
  expect(sampleTimingUpdate({ ...saved, id: "my-course" }, file)).toBeUndefined();
});
