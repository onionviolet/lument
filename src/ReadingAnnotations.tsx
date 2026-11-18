import { useId, useState } from "react";
import type { Element, Root, Text } from "hast";

import { passageMarks, type PassageAnnotation } from "./reading-anchors";

// The glossary remains ordinary Markdown. Code fences and neighboring sections
// are outside the glossary, and a duplicate term has no automatic meaning.
export function readingGlossary(markdown: string) {
  const terms = new Map<string, string>();
  const duplicates = new Set<string>();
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
    for (const label of [
      term,
      ...aliases.filter((alias) => alias && !alias.includes("=")),
    ]) {
      const key = label.toLowerCase();
      if (terms.has(key)) duplicates.add(key);
      else terms.set(key, definition);
    }
  }
  for (const key of duplicates) terms.delete(key);
  return terms;
}

type Mark = { start: number; end: number; detail: string; text?: string; term?: string };

function splitMarks<T>(
  text: string,
  marks: Mark[],
  plain: (value: string) => T,
  marked: (value: string, detail: string, start: number, term?: string) => T,
) {
  const parts: T[] = [];
  let offset = 0;
  for (const mark of marks) {
    if (mark.start < offset) continue;
    if (offset < mark.start) parts.push(plain(text.slice(offset, mark.start)));
    parts.push(
      marked(
        mark.text ?? text.slice(mark.start, mark.end),
        mark.detail,
        mark.start,
        mark.term,
      ),
    );
    offset = mark.end;
  }
  if (offset < text.length) parts.push(plain(text.slice(offset)));
  return parts;
}

export function ReadingMark({
  text,
  detail,
}: {
  text: string;
  detail: string;
}) {
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [tooltipOffset, setTooltipOffset] = useState(0);
  const id = useId();
  function reveal(target: HTMLElement) {
    const maxWidth = Math.min(304, window.innerWidth * 0.7) + 24;
    setTooltipOffset(
      Math.min(
        0,
        window.innerWidth - target.getBoundingClientRect().left - maxWidth,
      ),
    );
    setDismissed(false);
  }
  return (
    <span
      className="reading-mark"
      data-open={open || undefined}
      data-dismissed={dismissed || undefined}
      onPointerEnter={(event) => reveal(event.currentTarget)}
      onBlur={() => {
        setOpen(false);
        setDismissed(false);
      }}
    >
      <button
        type="button"
        aria-describedby={id}
        onFocus={(event) => reveal(event.currentTarget)}
        onClick={() => {
          setDismissed(open);
          setOpen(!open);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            setOpen(false);
            setDismissed(true);
          }
        }}
      >
        {text}
      </button>
      <span
        className="reading-mark-tooltip"
        role="tooltip"
        id={id}
        style={{ insetInlineStart: tooltipOffset }}
      >
        {detail}
      </span>
    </span>
  );
}

export function AnnotatedText({
  text,
  annotations,
}: {
  text: string;
  annotations: PassageAnnotation[];
}) {
  return splitMarks<React.ReactNode>(
    text,
    passageMarks(text, annotations),
    (value) => value,
    (value, detail, start) => (
      <ReadingMark key={start} text={value} detail={detail} />
    ),
  );
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Glossary terms appear wherever they are written, as whole words, at most twice per page.
const termUses = 2;
function termPattern(keys: Iterable<string>) {
  const sorted = [...keys].sort((a, b) => b.length - a.length).map(escapeRegExp);
  return sorted.length ? new RegExp(`(?<![\\p{L}\\p{N}-])(?:${sorted.join("|")})(?![\\p{L}\\p{N}-])`, "giu") : undefined;
}

export function rehypeReadingAnnotations(options: {
  glossary: ReadonlyMap<string, string>;
  annotations: PassageAnnotation[];
  terms?: ReadonlyMap<string, unknown>;
}) {
  return (tree: Root) => {
    const pattern = options.terms ? termPattern(options.terms.keys()) : undefined;
    if (!options.glossary.size && !options.annotations.length && !pattern) return;
    const used = new Map<string, number>();
    const groups: { parent: Element | Root; node: Text; plain: boolean }[] = [];
    // Headings, bold definitions and links keep their own text; terms are marked in running prose.
    const noTerms = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "strong", "b", "th"]);
    function visit(parent: Element | Root, plain = true) {
      if (
        parent.type === "element" &&
        (["a", "button", "code", "pre", "math", "svg"].includes(
          parent.tagName,
        ) ||
          !!parent.properties.dataReading ||
          (Array.isArray(parent.properties.className) &&
            parent.properties.className.some((name) =>
              String(name).startsWith("katex"),
            )))
      )
        return;
      const prose = plain && !(parent.type === "element" && noTerms.has(parent.tagName));
      for (const child of parent.children) {
        if (child.type === "text") groups.push({ parent, node: child, plain: prose });
        else if (child.type === "element") visit(child, prose);
      }
    }
    visit(tree);
    const separators = "\u0000";
    const saved = passageMarks(
      groups.map(({ node }) => node.value).join(separators),
      options.annotations,
    );
    let offset = 0;
    let savedIndex = 0;
    for (const { parent, node, plain } of groups) {
      const end = offset + node.value.length;
      const marks: Mark[] = [];
      while (savedIndex < saved.length && saved[savedIndex].start < end) {
        const mark = saved[savedIndex++];
        if (mark.start >= offset && mark.end <= end)
          marks.push({
            ...mark,
            start: mark.start - offset,
            end: mark.end - offset,
          });
      }
      offset = end + separators.length;
      for (const match of node.value.matchAll(/\[\[([^\]\n]+)\]\]/g)) {
        const detail = options.glossary.get(match[1].trim().toLowerCase());
        if (detail)
          marks.push({
            start: match.index,
            end: match.index + match[0].length,
            text: match[1],
            detail,
          });
      }
      if (pattern && plain) {
        for (const match of node.value.matchAll(pattern)) {
          const key = match[0].toLowerCase();
          const count = used.get(key) ?? 0;
          if (count >= termUses || marks.some((mark) => mark.start < match.index + match[0].length && match.index < mark.end)) continue;
          used.set(key, count + 1);
          marks.push({ start: match.index, end: match.index + match[0].length, detail: "", term: key });
        }
      }
      if (!marks.length) continue;
      marks.sort((a, b) => a.start - b.start || b.end - a.end);
      const parts = splitMarks<Text | Element>(
        node.value,
        marks,
        (value) => ({ type: "text", value }),
        (value, detail, _start, term) => ({
          type: "element",
          tagName: "span",
          properties: term ? { dataTerm: term } : { dataReadingAnnotation: detail },
          children: [{ type: "text", value }],
        }),
      );
      parent.children.splice(parent.children.indexOf(node), 1, ...parts);
    }
  };
}
