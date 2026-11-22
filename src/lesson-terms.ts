// The `## Terms` section of a Markdown lesson: `term | definition | alias` rows.
// The glossary remains ordinary Markdown. Code fences and neighboring sections
// are outside it. Aliases containing `=` are reserved and ignored.
export type GlossaryRow = { term: string; definition: string; aliases: string[] };

export function glossaryRows(markdown: string): GlossaryRow[] {
  const rows: GlossaryRow[] = [];
  let inside = false;
  let fence = "";
  for (const line of markdown.split(/\r?\n/)) {
    const delimiter = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (delimiter) {
      if (!fence) fence = delimiter[1];
      else if (
        delimiter[1][0] === fence[0] &&
        delimiter[1].length >= fence.length &&
        !delimiter[2].trim()
      )
        fence = "";
      continue;
    }
    if (fence) continue;
    if (/^ {0,3}#{1,2}\s/.test(line)) {
      inside = /^ {0,3}##\s+terms\s*#*\s*$/i.test(line);
      continue;
    }
    if (!inside || /^ {4}|^\t/.test(line)) continue;
    const [term, definition, ...aliases] = line
      .replace(/^\s*[-*]\s+/, "")
      .split("|")
      .map((part) => part.trim());
    if (!term || !definition) continue;
    rows.push({
      term,
      definition,
      aliases: aliases.filter((alias) => alias && !alias.includes("=")),
    });
  }
  return rows;
}

// Hover meanings keyed by lowercase label. A duplicate label has no automatic meaning.
export function readingGlossary(markdown: string) {
  const terms = new Map<string, string>();
  const duplicates = new Set<string>();
  for (const row of glossaryRows(markdown))
    for (const label of [row.term, ...row.aliases]) {
      const key = label.toLowerCase();
      if (terms.has(key)) duplicates.add(key);
      else terms.set(key, row.definition);
    }
  for (const key of duplicates) terms.delete(key);
  return terms;
}

// The first `# ` heading outside a code fence, else the file name without its extension.
export function lessonTitle(markdown: string, path: string) {
  let fence = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^ {0,3}(`{3,}|~{3,})/.test(line)) fence = !fence;
    const heading = !fence && /^ {0,3}#\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) return heading[1];
  }
  return (path.split(/[\\/]/).at(-1) || "Lesson").replace(/\.(md|markdown)$/i, "");
}
