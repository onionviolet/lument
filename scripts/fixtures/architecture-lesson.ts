import { importGuide, savePolicy } from "../../src/guide";
import { blank, type Workspace } from "../../src/model";
import type { StudySheet } from "../../src/study-sheet";

export const studyTime = Date.parse("2026-12-26T20:00:00-06:00");
export const answerTime = Date.parse("2026-12-27T00:00:00-06:00");

export const lesson: StudySheet = {
  schema: "lumen-study-sheet-2",
  id: "synthetic-architecture-switch",
  title: "What happens when you press the bed button?",
  subtitle: "A small software architecture lesson • December 26",
  source: { label: "Synthetic switch example", note: "An invented system with three parts." },
  styles: [{
    id: "trace",
    name: "Trace the press",
    lesson: {
      idea: "Architecture is how the parts divide the work. The screen receives a press. The switch holds one value, on or off. A separate rest rule decides what to do with that value.",
      spot: "Ask what changed after one press. Then ask who reads that change.",
      move: "Start with a hallway light: press the wall switch once from off and its value becomes on. Press again and it becomes off.",
      why: "The switch holds a value between presses. A component can read that value later and act on it.",
      trap: "A control labeled Bed can change one value. The name alone tells you nothing about what other rules have run.",
    },
  }],
  questions: [
    {
      id: "Guess-1", style: "trace", ref: { label: "One press" },
      prompt: "The bed switch starts off. You press Bed once. What value does the switch hold immediately afterward?",
      check: { kind: "text", accepted: ["on"], key: "computed" },
      steps: ["The press reaches the switch handler.", "The handler flips off to on."],
      teach: "Trace the input separately from the saved value.",
    },
    {
      id: "Guess-2", style: "trace", ref: { label: "Two presses" },
      prompt: "Start from off. Press Bed twice before any other component runs. What value does the switch hold?",
      check: { kind: "text", accepted: ["off"], key: "computed" },
      steps: ["The first press leaves the switch on.", "The second press flips on to off."],
      teach: "Follow each change in order, even when the final value matches the starting value.",
    },
  ],
};

const earlySource = "The Bed control flips a switch when pressed. The example leaves the timing of the separate rest rule unspecified.";
export const correctedSource = "Pressing Bed only flips the saved switch. The rest rule runs separately and has not yet read the new value in the immediate snapshot.";
export const correction: StudySheet = {
  ...lesson,
  source: { ...lesson.source, note: "Corrected source: the immediate snapshot is before the rest rule reads the switch." },
  questions: lesson.questions.map((item) => ({
    ...item,
    prompt: item.id === "Guess-1"
      ? "The bed switch starts off. You press Bed once. The rest rule has not run. What value does the switch hold?"
      : item.prompt,
    ref: { ...item.ref!, locator: "Corrected example, immediate snapshot" },
  })),
};

export const answerGuide: StudySheet = {
  schema: "lumen-study-sheet-2",
  id: "synthetic-architecture-return",
  title: "Return tomorrow: the switch and the rest rule",
  subtitle: "Opens December 27",
  source: { label: "Synthetic switch example", note: "Corrected source, immediate snapshot." },
  styles: [{
    id: "trace", name: "Follow the handoff",
    lesson: {
      idea: "Trace one part at a time. Identify the information each part has received.",
      spot: "The question specifies when to look.",
      move: "Read the parts in event order.",
      why: "In a system with separate responsibilities, the timing of a read can change what you observe.",
      trap: "Check which component has run at the time named in the question.",
    },
  }],
  questions: [{
    id: "Return", style: "trace", ref: { label: "Corrected example, immediate snapshot" },
    prompt: "The bed switch starts off. You press Bed once. The rest rule has yet to run. What changed at that instant? Now assume the separate timer ticks once per second, each resting tick adds 2 rest points, and you need 6 points. When the clock advance changes from 3 to 7 simulated minutes per tick, how many real seconds and simulated minutes does a full rest take?",
    steps: [
      "The saved bed switch is now on. The press handler did that one job.",
      "The rest rule still has to read the switch and decide whether to start resting.",
      "At 2 points per tick, reaching 6 points takes three ticks: 2, 4, then 6. At one tick per second, that's 3 real seconds.",
      "The new setting advances 7 simulated minutes on each of those three ticks: 7, 14, then 21 simulated minutes. The old setting would have advanced 9.",
      "The timer supplies the ticks. The rest rule adds points every tick. The clock setting governs simulated minutes per tick, so editing it changes the clock total while the rest count stays at three ticks.",
    ],
    teach: "When you explain architecture, name the component that owns each decision and the state it reads.",
  }],
};

export function architectureFixture() {
  let w = importGuide(blank(), lesson, {
    now: studyTime, review: { name: "switch-example.md", text: earlySource },
  }).workspace;
  w = importGuide(w, answerGuide, { now: studyTime }).workspace;
  return savePolicy(w, {
    id: "guide:" + answerGuide.id,
    aiHelp: "unset",
    collected: [],
    examWindows: [{ id: "overnight", label: "the overnight answer hold", start: 0, end: answerTime }],
    updated: studyTime,
  }, studyTime);
}

export function applySourceCorrection(w: Workspace) {
  return importGuide(w, correction, {
    now: studyTime + 3_000, review: { name: "switch-example.md", text: correctedSource },
  }).workspace;
}
