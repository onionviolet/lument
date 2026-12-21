import { longChoice } from "./long-choice.mjs";

// A disposable edit to ticket-method.course.json. Keep the old calculation and
// introduce one genuinely different question without giving the rule in the title.
export function playlistEdit(course) {
  const edit = structuredClone(course);
  const transfer = edit.lessons[0];
  transfer.title = "Two selections";
  const calculation = transfer.questions[2];
  calculation.id = "envelope-reformatted";
  // Keep the three products but add the same explanations used by the long review.
  calculation.options = longChoice(course).lessons[0].questions[0].options.slice(0, 3);
  for (const option of calculation.options) option.label = option.label.replaceAll(" × ", "×");
  transfer.questions.push({
    id: "playlist", prompt: "A player shuffles 12 different songs once and plays the first two entries. Five songs are live recordings. If the first is live, what is the chance the second is live?",
    key: "remaining",
    options: [
      { id: "remaining", label: "4/11", rationale: "One live track has played. Four live recordings remain in the eleven unplayed positions." },
      { id: "reset", label: "5/12", rationale: "That fits two independent random picks from the whole library. Here the player moves along a single shuffled list." },
      { id: "both", label: "5/12 × 4/11", rationale: "That gives the chance that both are live before either plays. The first track is already known to be live." },
    ],
  });
  return edit;
}
