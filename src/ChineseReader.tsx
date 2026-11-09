import { useMemo, useState } from "react";
import { pinyin } from "pinyin-pro";
import { useChineseDictionary, type ChineseDictionary } from "./chinese-dictionary";

export type ChineseSegment = {
  text: string;
  reading: string;
  meaning?: string;
  source?: "annotation" | "automatic" | "dictionary";
};

// Meanings come from authored annotations or exact dictionary entries, never pronunciation guesses.
// Braces avoid the [[note link]] syntax. Annotations cannot cross Markdown nodes.
export function chineseSegments(text: string, dictionary?: ChineseDictionary): ChineseSegment[] {
  const segmenter = new Intl.Segmenter("zh", { granularity: "word" });
  const automatic = (value: string): ChineseSegment[] =>
    Array.from(segmenter.segment(value), ({ segment }) =>
      /\p{Script=Han}/u.test(segment)
        ? { text: segment, reading: pinyin(segment, { toneType: "symbol" }),
          meaning: dictionary?.get(segment)?.join("\n"),
          source: dictionary?.has(segment) ? "dictionary" : "automatic" }
        : { text: segment, reading: "" },
    );
  const result: ChineseSegment[] = [];
  const annotations = /\{\{([^{}|\n]*\p{Script=Han}[^{}|\n]*)\|([^{}|\n]+)\|([^{}|\n]+)\}\}/gu;
  let end = 0;
  for (const match of text.matchAll(annotations)) {
    if (!match[1].trim() || !match[2].trim() || !match[3].trim()) continue;
    result.push(...automatic(text.slice(end, match.index)));
    result.push({ text: match[1], reading: match[2].trim(), meaning: match[3].trim(), source: "annotation" });
    end = match.index + match[0].length;
  }
  result.push(...automatic(text.slice(end)));
  return result;
}

export function readingHint(part: ChineseSegment) {
  return `${part.reading}\n${part.meaning || "Meaning unavailable; add a note annotation."}\n${part.source === "annotation" ? "Note annotation" : part.source === "dictionary" ? "CC-CEDICT dictionary senses; context not selected. Pronunciation above is automatic." : "Automatic pronunciation; check context"}`;
}

export function ChineseWord({ part, pinyinOnly = false }: { part: ChineseSegment; pinyinOnly?: boolean }) {
  const [active, setActive] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const hint = pinyinOnly ? part.reading : readingHint(part);
  return (
    <span
      className={`chinese-word${active ? " active" : ""}`}
      tabIndex={0}
      role="button"
      aria-label={`${part.text}: ${hint}`}
      aria-expanded={active}
      data-pinyin={hint}
      data-reading-source={part.source}
      // Escape must dismiss even while the pointer remains over the word.
      data-dismissed={dismissed || undefined}
      onMouseEnter={() => setDismissed(false)}
      onFocus={() => setDismissed(false)}
      onBlur={() => { setActive(false); setDismissed(false); }}
      onClick={() => { setDismissed(active); setActive(!active); }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setDismissed(active);
          setActive(!active);
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setActive(false);
          setDismissed(true);
        }
      }}
    >
      {part.text}
    </span>
  );
}

export function ChineseReader({ text }: { text: string }) {
  const dictionary = useChineseDictionary(true);
  const segments = useMemo(() => chineseSegments(text, dictionary), [text, dictionary]);
  return (
    <div className="document-text chinese-reader">
      {segments.map((part, i) => part.reading ? <ChineseWord key={i} part={part} /> : part.text)}
    </div>
  );
}
