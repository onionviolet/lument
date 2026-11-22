// Split a Markdown lesson at its `##` headings for the reader's section list.
// Headings inside code fences are text. The part before the first `##` is the
// introduction.
export type LessonSection = {
  key: string;
  title: string;
  // Markdown for the section body, without its `##` heading line.
  body: string;
  intro: boolean;
  // An introduction holding only the `#` title is shown but not listed.
  titleOnly?: boolean;
};

// Inline Markdown and `{{word|pinyin|meaning}}` glosses reduced to the visible words.
export function plainHeading(text: string) {
  return text
    .replace(/\{\{([^{}|\n]+)\|[^{}\n]*\}\}/g, "$1")
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, label) => label || target)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~]/g, "")
    .trim();
}

export function lessonSections(markdown: string): LessonSection[] {
  const lines = markdown.split(/\r?\n/);
  const sections: LessonSection[] = [];
  let fence = "";
  let title = "";
  let current: string[] = [];
  let heading: string | undefined;
  const used = new Map<string, number>();
  const flush = () => {
    const body = current.join("\n");
    if (heading === undefined) {
      if (body.trim())
        sections.push({
          key: "intro",
          title: title || "Introduction",
          body,
          intro: true,
          titleOnly: !body.replace(/^ {0,3}#\s+.*$/m, "").trim(),
        });
    } else {
      const name = plainHeading(heading) || "Untitled section";
      const count = (used.get(name) ?? 0) + 1;
      used.set(name, count);
      sections.push({ key: count > 1 ? `${name} (${count})` : name, title: name, body, intro: false });
    }
  };
  for (const line of lines) {
    const delimiter = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (delimiter) {
      if (!fence) fence = delimiter[1];
      else if (delimiter[1][0] === fence[0] && delimiter[1].length >= fence.length && !delimiter[2].trim())
        fence = "";
    }
    const h2 = !fence && !delimiter && /^ {0,3}##\s+(.+?)\s*#*\s*$/.exec(line);
    const h1 = !fence && !delimiter && heading === undefined && !title && /^ {0,3}#\s+(.+?)\s*#*\s*$/.exec(line);
    if (h1) title = plainHeading(h1[1]);
    if (h2) {
      flush();
      heading = h2[1];
      current = [];
    } else current.push(line);
  }
  flush();
  return sections;
}
