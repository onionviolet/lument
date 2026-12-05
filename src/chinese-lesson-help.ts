import { createContext } from "react";

export type LessonExample = { text: string; source: "Textbook pattern" | "Lesson passage" };
export type LessonPattern = { name: string; gloss: string };
// assigned: the word's number on the teacher's assigned list, when there is one.
export type LessonWordHelp = { reading?: string; meaning?: string; examples: LessonExample[]; assigned?: number; pattern?: LessonPattern };

export const ChineseLessonHelp = createContext<ReadonlyMap<string, LessonWordHelp> | undefined>(undefined);

// Resolve only the matching local lesson family. A generic scan name such as
// "Simplified L19" can use a unique L19 companion in the same directory.
export function lessonHelpPaths(path: string, siblings: string[]) {
  const slash = path.lastIndexOf("/");
  const directory = path.slice(0, slash + 1);
  const name = path.slice(slash + 1);
  const lesson = /^(?:(?:Simplified|Traditional) )?(L\d+)(?=[_ .]|$)/i.exec(name)?.[1];
  if (!lesson) return {};
  const prefix = name.match(/^(L\d+_.+?)_(?:词汇句型_悬停|词汇_悬停|朗读文本_悬停|练习_悬停|Canvas词汇)\.md$/i)?.[1];
  // A lesson's word list is "词汇句型" (words and patterns) or, when it has no patterns, plain "词汇".
  const suffixes = ["_词汇句型_悬停.md", "_词汇_悬停.md"];
  const candidates = siblings.filter((file) =>
    file.startsWith(directory + lesson + "_") && !file.slice(directory.length).includes("/") && suffixes.some((end) => file.endsWith(end)),
  );
  const vocabulary = prefix ? suffixes.map((end) => directory + prefix + end).find((file) => candidates.includes(file)) :
    /^(?:Simplified|Traditional) L\d+\.pinyin\.json$/i.test(name) && candidates.length === 1 ? candidates[0] : undefined;
  const suffix = vocabulary && suffixes.find((end) => vocabulary.endsWith(end));
  const base = vocabulary && suffix && vocabulary.slice(0, -suffix.length);
  const passage = base && base + "_朗读文本_悬停.md";
  const assigned = base && base + "_Canvas词汇.md";
  return {
    vocabulary,
    passage: passage && siblings.includes(passage) ? passage : undefined,
    assigned: assigned && siblings.includes(assigned) ? assigned : undefined,
  };
}

const annotation = /\{\{([^{}|\n]*\p{Script=Han}[^{}|\n]*)\|([^{}|\n]+)\|([^{}|\n]+)\}\}/gu;

export function indexLessonHelp(vocabulary: string, passage: string, assignedList = "") {
  const index = new Map<string, LessonWordHelp>();
  function entry(term: string) {
    let word = index.get(term);
    if (!word) index.set(term, word = { examples: [] });
    return word;
  }

  function collect(text: string, source: "vocabulary" | LessonExample["source"]) {
    const sections = text.split(/^##[\t ]+/m).slice(1);
    const heading = { vocabulary: "词汇", "Textbook pattern": "句型", "Lesson passage": "课文" }[source];
    const section = sections.find((part) => part.split(/\r?\n/, 1)[0].trim() === heading);
    // A word list without a 词汇 heading (for example a teacher's list and the full book list) is read whole.
    const whole = source === "vocabulary" && !section && !sections.some((part) => part.split(/\r?\n/, 1)[0].trim() === "句型");
    if (!section && !whole) return;
    const body = section ? section.replace(/^[^\n]*\n?/, "") : text;
    if (source === "vocabulary") {
      for (const [, term, reading, meaning] of body.matchAll(annotation)) {
        if (reading.trim() && meaning.trim()) {
          const word = entry(term.trim());
          // Do not pick a book gloss if its list supplies conflicting entries.
          const key = term.trim();
          if (conflicts.has(key)) continue;
          if (word.meaning && (word.meaning !== meaning.trim() || word.reading !== reading.trim())) {
            conflicts.add(key);
            delete word.reading;
            delete word.meaning;
          } else {
            word.reading = reading.trim();
            word.meaning = meaning.trim();
          }
        }
      }
      return;
    }
    // Treat inline annotations as tokens so punctuation in their glosses never splits a sentence.
    const lines = body.match(/(?:\{\{[^{}\n]*\}\}|[^{}。！？\n])+[。！？]+[」』”’]?/gu) ?? [];
    for (const line of lines) {
      const sentence = line.replace(annotation, "$1").trim();
      if (sentence.length > 140 || /[⋯…{}]/u.test(sentence) || !/\p{Script=Han}/u.test(sentence)) continue;
      for (const [, term] of line.matchAll(annotation)) {
        const word = index.get(term.trim());
        if (!word?.meaning || word.examples.length >= 3 || word.examples.some((example) => example.text === sentence)) continue;
        word.examples.push({ text: sentence, source });
      }
    }
  }

  // Pattern headings look like **毫无 n.** (no ... at all); each Han run of two or more characters names its word.
  function collectPatterns() {
    const section = vocabulary.split(/^##[\t ]+/m).find((part) => part.split(/\r?\n/, 1)[0].trim() === "句型");
    for (const [, name, gloss] of section?.matchAll(/^\*\*(.+?)\*\*[\t ]*(?:\((.+)\))?[\t ]*$/gmu) ?? []) {
      for (const run of name.match(/\p{Script=Han}{2,}/gu) ?? []) {
        const word = entry(run);
        word.pattern ??= { name: name.trim(), gloss: (gloss ?? "").trim() };
      }
    }
  }
  function collectAssigned() {
    for (const [, number, term] of assignedList.matchAll(/^[\t ]*(\d+)\.[\t ]+\{\{([^{}|\n]+)\|/gmu)) {
      entry(term.trim()).assigned ??= Number(number);
    }
  }

  const conflicts = new Set<string>();
  collect(vocabulary, "vocabulary");
  collectPatterns();
  collectAssigned();
  collect(vocabulary, "Textbook pattern");
  collect(passage, "Lesson passage");
  return index;
}
