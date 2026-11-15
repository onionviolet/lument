import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { pinyin } from "pinyin-pro";
import { chineseSense, rankSenses, useChineseDictionary, type ChineseDictionary } from "./chinese-dictionary";

export type ChineseSegment = {
  text: string;
  reading: string;
  meaning?: string;
  source?: "annotation" | "automatic" | "dictionary";
};

// Meanings come from authored annotations or exact dictionary entries, never pronunciation guesses.
// Dictionary meanings are one sense per line, ranked for the reading used in the sentence.
// Braces avoid the [[note link]] syntax. Annotations cannot cross Markdown nodes.
export function chineseSegments(text: string, dictionary?: ChineseDictionary): ChineseSegment[] {
  const segmenter = new Intl.Segmenter("zh", { granularity: "word" });
  const automatic = (value: string): ChineseSegment[] =>
    Array.from(segmenter.segment(value), ({ segment }): ChineseSegment => {
      if (!/\p{Script=Han}/u.test(segment)) return { text: segment, reading: "" };
      const reading = pinyin(segment, { toneType: "symbol" });
      const entries = dictionary?.get(segment);
      return { text: segment, reading,
        meaning: entries && rankSenses(entries, reading).join("\n"),
        source: entries ? "dictionary" : "automatic" };
    });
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

const sourceNote = {
  annotation: "From this lesson's own note.",
  dictionary: "CC-CEDICT senses. Pinyin is automatic and the sense is not chosen for this sentence.",
  automatic: "Automatic pinyin; check it against the sentence. Add a note annotation for a meaning.",
};

// The short line shown on hover: the leading glosses of the best sense, without measure words.
function glance(text: string) {
  const pieces = text.split("; ").filter((piece) => !piece.startsWith("CL:"));
  return (pieces.length ? pieces : [text]).slice(0, 3).join("; ");
}

// Only one card stays pinned across the whole page.
let closePinned: (() => void) | undefined;

export function ChineseWord({ part, pinyinOnly = false }: { part: ChineseSegment; pinyinOnly?: boolean }) {
  const [mode, setMode] = useState<"closed" | "glance" | "pinned">("closed");
  const word = useRef<HTMLSpanElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const keepOnBlur = useRef(false);
  const id = useId();
  const hint = pinyinOnly ? part.reading : readingHint(part);
  const pinned = mode === "pinned";
  const senses = useMemo(
    () => mode === "closed" || pinyinOnly || !part.meaning ? [] :
      (part.source === "dictionary" ? part.meaning.split("\n") : [part.meaning])
        .map((line) => chineseSense(line, part.reading)),
    [mode, pinyinOnly, part],
  );

  const close = useCallback(() => {
    if (closePinned === close) closePinned = undefined;
    setMode("closed");
  }, []);
  function toggle() {
    if (pinned) return close();
    closePinned?.();
    closePinned = close;
    setMode("pinned");
  }
  useEffect(() => close, [close]);

  // A pinned card stays while its text is selected or copied; outside clicks and Escape close it.
  useEffect(() => {
    if (!pinned) return;
    function pointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (card.current?.contains(target)) keepOnBlur.current = document.activeElement === word.current;
      else if (!word.current?.contains(target)) close();
    }
    function keyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    }
    document.addEventListener("pointerdown", pointerDown, true);
    document.addEventListener("keydown", keyDown, true);
    return () => {
      document.removeEventListener("pointerdown", pointerDown, true);
      document.removeEventListener("keydown", keyDown, true);
    };
  }, [pinned, close]);

  // Above the word when there is room, below otherwise, and always inside the viewport.
  useLayoutEffect(() => {
    if (mode === "closed") return;
    function place() {
      const target = word.current;
      const box = card.current;
      if (!target || !box) return;
      box.style.left = "0px";
      box.style.top = "0px";
      const origin = box.getBoundingClientRect();
      const anchor = target.getClientRects()[0] ?? target.getBoundingClientRect();
      const margin = 8;
      const gap = 6;
      const wanted = pinyinOnly ? anchor.left + anchor.width / 2 - origin.width / 2 : anchor.left;
      const left = Math.max(margin, Math.min(wanted, document.documentElement.clientWidth - origin.width - margin));
      const above = anchor.top - origin.height - gap;
      const top = above >= margin ? above
        : Math.max(margin, Math.min(anchor.bottom + gap, window.innerHeight - origin.height - margin));
      box.style.left = `${left - origin.left}px`;
      box.style.top = `${top - origin.top}px`;
    }
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [mode, pinyinOnly, senses]);

  const best = senses[0];
  const severalReadings = new Set(senses.map((sense) => sense.reading)).size > 1;
  return (
    <span
      ref={word}
      className={`chinese-word${pinned ? " active" : ""}`}
      tabIndex={0}
      role="button"
      aria-label={`${part.text}: ${hint}`}
      aria-expanded={pinned}
      aria-describedby={mode === "closed" ? undefined : id}
      data-pinyin={hint}
      data-reading-source={part.source}
      onMouseEnter={() => setMode((now) => now === "closed" ? "glance" : now)}
      onMouseLeave={(e) => {
        const focused = e.currentTarget.matches(":focus-visible");
        setMode((now) => now === "glance" && !focused ? "closed" : now);
      }}
      onFocus={(e) => {
        if (e.currentTarget.matches(":focus-visible")) setMode((now) => now === "closed" ? "glance" : now);
      }}
      onBlur={() => {
        if (keepOnBlur.current) keepOnBlur.current = false;
        else close();
      }}
      onClick={toggle}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggle();
        } else if (e.key === "Escape" && mode !== "closed") {
          // Escape must dismiss even while the pointer remains over the word.
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
    >
      {part.text}
      {mode !== "closed" && createPortal(
        <div ref={card} id={id} className="word-card" role={pinned ? "group" : "tooltip"}
          aria-label={pinned ? `${part.text} details` : undefined}
          data-pinned={pinned || undefined} data-pinyin-only={pinyinOnly || undefined}
          // React events cross the portal; a click in the card must not toggle the word.
          onClick={(e) => e.stopPropagation()}>
          <div className="word-card-head">
            {!pinyinOnly && <span className="word-card-term" lang="zh">{part.text}</span>}
            <span className="word-card-reading">{part.reading}</span>
          </div>
          {!pinyinOnly && !pinned && (
            <p className="word-card-gloss">{best ? glance(best.text) : "No dictionary entry."}</p>
          )}
          {!pinyinOnly && !pinned && senses.length > 1 && (
            <p className="word-card-more">{senses.length - 1} more {senses.length === 2 ? "sense" : "senses"}. Click the word.</p>
          )}
          {!pinyinOnly && pinned && (
            <>
              {senses.length > 0 && (
                <ol className="word-card-senses">
                  {senses.map((sense, i) => (
                    <li key={i} data-fit={sense.fit}>
                      {severalReadings && sense.reading && <span className="word-card-sense-reading">{sense.reading}</span>}
                      {sense.text}
                    </li>
                  ))}
                </ol>
              )}
              <p className="word-card-more">{sourceNote[part.source || "automatic"]}</p>
            </>
          )}
        </div>,
        document.body,
      )}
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
