import {
  blank,
  id,
  newCard,
  newSet,
  type Workspace,
  type Activity,
} from "./model";
export function demo(): Workspace {
  const w = blank();
  const subjects = [
    {
      subject: "Mathematics",
      title: "Derivatives, from first principles",
      objective: "Use the power rule to find a derivative at a point.",
      text: "# Rate of change\n\nA derivative describes instantaneous rate of change. For $f(x)=x^n$, the power rule gives $f'(x)=nx^{n-1}$.\n\n## A worked example\nFor $f(x)=x^3$, $f'(x)=3x^2$. At $x=2$, the slope is $3(2^2)=12$.\n\n## Why it works for a square\n$\\frac{(x+h)^2-x^2}{h}=2x+h$. As $h$ approaches zero, the slope approaches $2x$.",
      cards: [
        ["Derivative of $x^2$", "$2x$"],
        ["Derivative of $x^3$", "$3x^2$"],
        ["Derivative of a constant", "$0$"],
        ["What does a derivative measure?", "Instantaneous rate of change"],
      ],
      activity: {
        kind: "number",
        title: "Produce a slope",
        prompt: "For f(x) = x³, find f′(3). Enter a number.",
        answer: "27",
        hint: "Differentiate first, then substitute x = 3.",
        explanation: "The power rule gives f′(x) = 3x². At x = 3, 3 × 9 = 27.",
        tolerance: 0,
      },
    },
    {
      subject: "Programming",
      title: "Trace a small program",
      objective: "Track variable values through a loop.",
      text: "# Tracing state\n\nA trace records state after each instruction. This helps separate what code looks like from what it does.\n\n```python\ntotal = 0\nfor n in [1, 2, 3]:\n    total = total + n\nprint(total)\n```\n\nThe value of `total` is 1, then 3, then 6. The program prints `6`. Predict output before running code. Recheck each assignment when your prediction differs.",
      cards: [
        ["Initial value of total", "0"],
        ["total after adding 1 and 2", "3"],
        ["Output after adding 1, 2 and 3", "6"],
        ["Purpose of a trace", "Track state after each instruction"],
      ],
      activity: {
        kind: "code",
        title: "Predict and trace",
        prompt:
          "total = 1\nfor n in [2, 3, 4]:\n    total = total * n\nprint(total)\n\nWhat exact output is printed?",
        answer: "24",
        hint: "Record total after each multiplication: first 1 × 2.",
        explanation: "The trace is 2 → 6 → 24. The exact output is 24.",
      },
    },
    {
      subject: "Humanities",
      title: "Claims, evidence and interpretation",
      objective: "Compare two source positions and support a claim.",
      text: "# Compare positions\n\nThese are original fictional passages for argument practice, not historical quotations.\n\n## Passage A: city planner\n“A shared public square makes room for strangers to meet. A city should reserve common space even when private development would pay more.”\n\n## Passage B: shop owner\n“A quiet square is not enough. Shops bring daily life and jobs. A city should make space for trade alongside gathering.”\n\n## Reading task\nBoth value civic life. They emphasize different mechanisms: open common space and regular economic activity. An argument can compare these priorities without claiming the authors disagree about every point.",
      cards: [
        ["Passage A prioritizes", "Common public space"],
        ["Passage B prioritizes", "Trade alongside gathering"],
        ["What both passages value", "Civic life"],
        ["Evidence in an argument", "Specific support for a claim"],
      ],
      activity: {
        kind: "argument",
        title: "Build a source comparison",
        prompt:
          "Write a claim comparing the two positions. Use evidence from each passage and explain one limit of your interpretation.",
        answer: "",
        hint: "Identify a shared goal first. Then compare how each speaker wants to achieve it.",
        explanation:
          "A useful comparison separates a shared goal from different priorities. Cite a specific phrase from each passage and avoid inferring motives absent from the text.",
        rubric:
          "Check your response: (1) comparative claim, (2) evidence from A, (3) evidence from B, (4) explanation linking evidence to claim, (5) one uncertainty or limit.",
      },
    },
    {
      subject: "Language",
      title: "Everyday Chinese",
      objective: "Produce common Chinese phrases.",
      text: "# Everyday expressions\n\n你好 means hello. 谢谢 means thank you. 再见 means goodbye. 学习 means to study. These short phrases make good retrieval practice; listen with a Chinese voice if your browser offers one.",
      cards: [
        ["Hello", "你好"],
        ["Thank you", "谢谢"],
        ["Goodbye", "再见"],
        ["To study", "学习"],
      ],
      activity: {
        kind: "code",
        title: "Produce a phrase",
        prompt: "Write the Chinese phrase for “thank you”.",
        answer: "谢谢",
        hint: "Two identical characters.",
        explanation: "谢谢 is the common expression for thank you.",
      },
    },
  ] as const;
  for (const x of subjects) {
    const set = newSet(x.title);
    set.demo = true;
    set.description = x.objective;
    set.cards = x.cards.map(([term, definition]) => ({
      ...newCard(),
      term,
      definition,
      alternatives: definition.includes("$")
        ? [definition.replace(/\$/g, "")]
        : [],
    }));
    const sid = id(),
      rid = id();
    set.cards.forEach((c) => {
      c.sourceId = sid;
      c.sourceRevision = rid;
      c.authorship = "original demo";
    });
    w.sources.push({
      id: sid,
      title: x.title,
      location: "Original Lumen demonstration",
      author: "Lumen demo",
      kind: "Markdown",
      current: rid,
      missing: false,
      demo: true,
      revisions: [
        {
          id: rid,
          text: x.text,
          original: x.text,
          name: x.title + ".md",
          modified: Date.now(),
          created: Date.now(),
        },
      ],
    });
    w.sets.push(set);
    w.courses.push({
      id: id(),
      title: x.title,
      subject: x.subject,
      description: x.objective,
      demo: true,
      objectives: [
        {
          id: id(),
          title: x.objective,
          sourceId: sid,
          setId: set.id,
          introduced: false,
          studied: false,
          activity: { ...x.activity, id: id(), sourceId: sid } as Activity,
        },
      ],
    });
  }
  return w;
}

// A new profile gets fresh random IDs for the same samples. Drop that seed
// only for an explicit restore, never for ordinary imports or edited libraries.
function sampleContent({ courses, sets, sources }: Workspace) {
  const ids = new Map<string, number>();
  return JSON.stringify({ courses, sets, sources }, (key, value) => {
    if (["updated", "modified", "created"].includes(key) && typeof value === "number") return 0;
    if (["id", "sourceId", "setId", "current", "sourceRevision"].includes(key) && typeof value === "string") {
      if (!ids.has(value)) ids.set(value, ids.size);
      return ids.get(value);
    }
    return value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]])) : value;
  });
}

export function restoreDestination(current: Workspace, incoming: Workspace): Workspace {
  if (!current.courses.length || !incoming.courses.some(c => c.demo)) return current;
  for (const key of ["courses", "sets", "sources"] as const) {
    if (current[key].some(item => !item.demo || incoming[key].some(other => other.id === item.id))) return current;
  }
  // Even one saved note, policy, attempt or trashed record might refer to a
  // sample. Future non-empty collections should also keep the normal merge.
  for (const [key, value] of Object.entries(current)) {
    if (["schema", "courses", "sets", "sources", "ai", "preferences"].includes(key)) continue;
    if (value !== undefined && !(Array.isArray(value) && !value.length)) return current;
  }
  if (sampleContent(current) !== sampleContent(demo())) return current;
  return { ...current, courses: [], sources: [], sets: [] };
}
