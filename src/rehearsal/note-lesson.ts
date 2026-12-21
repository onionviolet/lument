// One lesson note in, a file course out. The note marks words as
// {{word|pinyin|meaning}}; an optional "## 填空" section lists blanks as
// "- sentence with [[key]] | wrong, wrong". The result goes through the same
// validation and review as a hand-written course.
import { lessonSections, plainHeading } from "../lesson-sections";
import { sha256 } from "../media";

const mark = /\{\{([^{}|\n]+)\|([^{}|\n]+)\|([^{}\n]+)\}\}/g;
const blanksHeading = /^(填空|blanks\b)/i;
const digest = async (text: string) => (await sha256(new TextEncoder().encode(text))).slice(0, 12);
const plain = (text: string) => text.replace(mark, "$1").replace(/\[\[([^\]|]+\|)?([^\]]*)\]\]/g, "$2").replace(/\*\*/g, "");
const cut = (text: string, max: number) => text.length > max ? text.slice(0, max - 1) + "…" : text;
const sentences = (text: string) => plain(text).split(/(?<=[。！？])|\n/).map(part => part.trim()).filter(Boolean);
// A word list is mostly marked words, so it cannot serve as an example sentence.
const isProse = (paragraph: string) => /[。！？]/.test(paragraph) &&
  paragraph.replace(mark, "").replace(/[\s\p{P}]/gu, "").length > [...paragraph.matchAll(mark)].length * 2;

function accepted(meaning: string) {
  const variants = meaning.split(";").flatMap(part =>
    [part, part.replace(/\([^)]*\)/g, " "), part.replace(/[()]/g, "")]);
  return [...new Set(variants.map(part => part.replace(/\s+/g, " ").trim()))]
    .filter(part => part && part !== meaning.trim()).slice(0, 16);
}

type Word = { id: string; hanzi: string; pinyin: string; meaning: string };

export async function noteCourse(fileName: string, text: string) {
  return notesCourse([{ name: fileName, text }]);
}

// Several notes can make one course, such as a word list, its reading text and a
// page of blanks. Choosing the same files again updates that course.
export async function notesCourse(files: { name: string; text: string }[]) {
  const notes = [...files].map(file => ({ ...file, name: file.name.normalize("NFC") }))
    .sort((a, b) => a.name < b.name ? -1 : 1);
  const read = notes.map(({ name, text }) => {
    const sections = lessonSections(text);
    const named = sections.filter(section => !section.intro);
    const heading = /^ {0,3}#\s+(.+?)\s*#*\s*$/m.exec(text)?.[1];
    const title = cut(heading ? plainHeading(heading) : name.replace(/\.md$/i, ""), 160);
    // A note without "##" headings is one section named after the note.
    return { title, parts: (named.length ? named : sections).map(part => part.intro ? { ...part, title } : part) };
  });
  const parts = read.flatMap(note => note.parts);
  const title = read[0].title;
  const source = "note.md";

  const words = new Map<string, Word>();
  const paragraphs: { section: string; anchor: string; raw: string }[] = [];
  const anchors = new Set<string>();
  for (const part of parts) {
    if (blanksHeading.test(part.title)) continue;
    const body = part.intro ? part.body.replace(/^ {0,3}#\s+.*$/m, "") : part.body;
    for (const raw of body.split(/\n\s*\n/).map(block => block.trim()).filter(Boolean)) {
      const section = part.title;
      // Keyed by content, so editing one paragraph leaves the others' history alone.
      let anchor = "p-" + await digest(section + "\n" + plain(raw));
      while (anchors.has(anchor)) anchor += "-2";
      anchors.add(anchor);
      paragraphs.push({ section, anchor, raw });
      for (const [, hanzi, pinyin, meaning] of raw.matchAll(mark)) {
        const key = hanzi.trim();
        if (!words.has(key)) words.set(key, { id: "w-" + await digest(key), hanzi: key,
          pinyin: cut(pinyin.trim(), 160), meaning: cut(meaning.trim(), 160) });
      }
    }
  }
  if (!words.size) throw new Error("This note has no {{word|pinyin|meaning}} words. For a .course.json course, select it together with its source files.");

  const prose = paragraphs.filter(paragraph => isProse(paragraph.raw));
  // A list paragraph changes whenever a word joins it, so its words are cited one
  // by one and keep their history.
  const listed = new Map<string, { section: string; anchor: string; text: string }>();
  const vocabulary = [];
  for (const section of new Set(paragraphs.map(paragraph => paragraph.section))) {
    const items = new Map<string, unknown>();
    for (const paragraph of paragraphs.filter(entry => entry.section === section)) {
      for (const [, hanzi, pinyin, meaning] of paragraph.raw.matchAll(mark)) {
        // A list shows what its own note says, so a correction there is not masked by another note.
        const word = { ...words.get(hanzi.trim())!, pinyin: cut(pinyin.trim(), 160), meaning: cut(meaning.trim(), 160) };
        if (items.has(word.id)) continue;
        const found = prose.find(entry => plain(entry.raw).includes(word.hanzi));
        const example = found && sentences(found.raw).find(sentence => sentence.includes(word.hanzi));
        let cite = found && example ? found.anchor : isProse(paragraph.raw) ? paragraph.anchor : "";
        if (!cite) {
          cite = "w-" + await digest(section + "\n" + word.hanzi);
          listed.set(cite, { section, anchor: cite, text: word.hanzi });
        }
        items.set(word.id, { ...word, accepted: accepted(word.meaning),
          example: cut(example ?? word.hanzi, 500), exampleMeaning: cut(found && example ? found.section : section, 500),
          source: source + "#" + cite });
      }
    }
    const list = [...items.values()];
    for (let at = 0; at < list.length; at += 80) vocabulary.push({
      kind: "vocabulary" as const, id: "words-" + await digest(section) + (at ? "-" + (at / 80 + 1) : ""),
      title: cut(section, 150) + (at ? ` (${at / 80 + 1})` : ""), items: list.slice(at, at + 80),
    });
  }

  const questions = [];
  let cited = paragraphs[0];
  const lines = parts.filter(part => blanksHeading.test(part.title))
    .flatMap(part => part.body.split(/\r?\n/)).filter(line => /^\s*[-*] /.test(line));
  for (const line of lines) {
    const match = /^\s*[-*] (.*?)\[\[([^\]]+)\]\](.*?)\|(?![^[]*\]\])(.+)$/.exec(line);
    if (!match) throw new Error(`Write each blank as "- sentence with [[word]] | wrong, wrong". Check: ${cut(line.trim(), 80)}`);
    const [, before, key, after, rest] = match;
    const choices = [key, ...rest.split(/[,，、]/)].map(choice => choice.trim()).filter(Boolean);
    const unknown = choices.find(choice => !words.has(choice));
    if (unknown) throw new Error(`Mark "${unknown}" as {{word|pinyin|meaning}} in the note before using it in a blank.`);
    if (new Set(choices).size < 2) throw new Error(`Give at least one wrong word for the blank with ${key}.`);
    const prompt = plain(`${before}___${after}`).trim();
    const identity = await digest(prompt + key);
    // Ordered by hash, so the answer is not always first and the order holds between imports.
    const order = await Promise.all([...new Set(choices)].map(async choice => [await digest(identity + choice), choice] as const));
    const full = prompt.replace("___", key);
    const home = prose.find(paragraph => plain(paragraph.raw).includes(full));
    if (home && !questions.length) cited = home;
    questions.push({ id: "q-" + identity, prompt: cut(prompt, 500), key: words.get(key.trim())!.id,
      options: order.sort(([a], [b]) => a.localeCompare(b)).map(([, choice]) => {
        const word = words.get(choice)!;
        return { id: word.id, label: word.hanzi, rationale: cut(`${word.pinyin} · ${word.meaning}`, 500) };
      }) });
  }

  const file = {
    schema: "lumen-file-course-1" as const, id: "note-" + await digest(notes.map(note => note.name.toLowerCase()).join("\n")),
    title, provenance: "authored" as const,
    lessons: [...vocabulary, ...questions.length ? [{
      kind: "choice" as const, id: "blanks", title: "填空", source: source + "#" + cited.anchor,
      model: { kind: "worked" as const, example: "Read what comes before and after the blank, then choose." },
      questions,
    }] : []],
  };
  // Every paragraph that is cited or readable prose, then the single list words.
  const used = new Set(JSON.stringify([vocabulary, cited.anchor]).match(/p-[0-9a-f]{12}(?:-2)*/g));
  const kept = [...paragraphs.filter(paragraph => isProse(paragraph.raw) || used.has(paragraph.anchor))
    .map(({ section, anchor, raw }) => ({ section, anchor, text: plain(raw) })), ...listed.values()];
  const body = `# ${title}\n\nFrom: ${notes.map(note => note.name).join(", ")}\n\n` + kept.map(entry =>
    `## ${entry.section} · ${cut(entry.text.replace(/\s+/g, " "), 14)} {#${entry.anchor}}\n\n${entry.text.replace(/^(#+) /gm, "")}\n`).join("\n");
  return { file, sources: { [source]: body } };
}
