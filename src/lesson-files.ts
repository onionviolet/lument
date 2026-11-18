// Lesson files are named L<number>_<title>[_<part>...].md, e.g.
// L19_考试的枪手问题_朗读文本_悬停.md. These helpers turn those names into
// readable labels and group one lesson's files together.

export type LessonFileName = { lesson: string; title: string; part: string };

const lessonName = /^(L\d+)_([^_]+)(?:_(.+))?\.md$/i;

export function parseLessonName(name: string): LessonFileName | undefined {
  const match = lessonName.exec(name);
  if (!match) return undefined;
  return { lesson: match[1].toUpperCase(), title: match[2], part: (match[3] ?? "").split("_").join(" · ") };
}

// The label shown in lists: "L18 暑假大学生在做什么 · 朗读文本 · 悬停".
export function fileLabel(name: string) {
  const parsed = parseLessonName(name);
  if (!parsed) return name.replace(/\.pinyin\.json$/i, "").replace(/\.md$/i, "");
  return [`${parsed.lesson} ${parsed.title}`, parsed.part].filter(Boolean).join(" · ");
}

// The short label inside one lesson's group or tabs: "朗读文本 · 悬停".
export function partLabel(name: string) {
  const parsed = parseLessonName(name);
  if (!parsed) return fileLabel(name);
  return parsed.part || "Notes";
}

export type FileGroup<T> =
  | { kind: "file"; entry: T }
  | { kind: "lesson"; lesson: string; title: string; entries: T[] };

// Two or more files of one lesson in a folder form a group, kept where its first file sits.
export function groupLessonFiles<T extends { name: string; directory: boolean }>(entries: T[]): FileGroup<T>[] {
  const byLesson = new Map<string, T[]>();
  for (const entry of entries) {
    const parsed = !entry.directory && parseLessonName(entry.name);
    if (parsed) byLesson.set(parsed.lesson, [...(byLesson.get(parsed.lesson) ?? []), entry]);
  }
  const groups: FileGroup<T>[] = [];
  const placed = new Set<string>();
  for (const entry of entries) {
    const parsed = !entry.directory && parseLessonName(entry.name);
    const family = parsed ? byLesson.get(parsed.lesson)! : [];
    if (!parsed || family.length < 2) groups.push({ kind: "file", entry });
    else if (!placed.has(parsed.lesson)) {
      placed.add(parsed.lesson);
      groups.push({ kind: "lesson", lesson: parsed.lesson, title: parsed.title, entries: family });
    }
  }
  return groups;
}

// Sibling lesson files that share this file's lesson number, in folder order.
export function lessonSiblings(path: string, siblings: string[]) {
  const slash = path.lastIndexOf("/");
  const directory = path.slice(0, slash + 1);
  const parsed = parseLessonName(path.slice(slash + 1));
  if (!parsed) return [];
  return siblings.filter((file) => {
    if (!file.startsWith(directory) || file.slice(directory.length).includes("/")) return false;
    return parseLessonName(file.slice(directory.length))?.lesson === parsed.lesson;
  });
}

// Author notes at the top of a study file (type line, source, usage) are folded away from the reading.
const aboutLine = /^(?:\*Type:[^\n]*\*|来源[:：][^\n]*|用法[:：][^\n]*|Open in Lumen[^\n]*)$/;

export type AuthorNotes = { head: string; about: string; body: string };

export function splitAuthorNotes(text: string): AuthorNotes | null {
  // YAML front matter (--- ... ---) is metadata for agents and tools, not reading.
  const front = /^---\r?\n([\s\S]*?)\r?\n---[\t ]*(?:\r?\n|$)/.exec(text);
  if (front) {
    const rest = splitAuthorNotes(text.slice(front[0].length).replace(/^\s+/, ""));
    const meta = front[1].trim();
    if (rest) return { ...rest, about: [meta, rest.about].filter(Boolean).join("\n\n") };
    // Keep the title above the folded notes.
    const body = text.slice(front[0].length).replace(/^\s+/, "");
    const title = /^#\s[^\n]*/.exec(body)?.[0] ?? "";
    return { head: title, about: meta, body: body.slice(title.length).replace(/^\s+/, "") };
  }
  const paragraphs = text.split(/\r?\n[\t ]*\r?\n/);
  const firstHeading = paragraphs.findIndex((paragraph) => /^##?\s/.test(paragraph.trim()));
  const titleEnd = firstHeading >= 0 && /^#\s/.test(paragraphs[firstHeading].trim()) ? firstHeading + 1 : 0;
  const about: string[] = [];
  const rest: string[] = [];
  paragraphs.forEach((paragraph, index) => {
    const preamble = index >= titleEnd && !paragraphs.slice(titleEnd, index + 1).some((p) => /^#{1,6}\s/.test(p.trim()));
    if (preamble && aboutLine.test(paragraph.trim())) about.push(paragraph.trim());
    else if (index >= titleEnd) rest.push(paragraph);
  });
  if (!about.length) return null;
  return { head: paragraphs.slice(0, titleEnd).join("\n\n"), about: about.join("\n\n"), body: rest.join("\n\n") };
}
