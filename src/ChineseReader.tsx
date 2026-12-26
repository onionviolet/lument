import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { pinyin } from "pinyin-pro";
import { chineseSense, rankSenses, useChineseDictionary, type ChineseDictionary } from "./chinese-dictionary";
import { ChineseLessonHelp, type LessonExample } from "./chinese-lesson-help";
import { speakChinese, toggleUnsure, useUnsureWords } from "./reader-marks";
import type { TermEntry } from "./term-glossary";

// Terms are read in the system's default language; Chinese words use the chosen Chinese voice.
function speakTerm(text: string) {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}

export type ChineseSegment = {
  text: string;
  reading: string;
  meaning?: string;
  // "term" is a glossary term from the linked folder (any subject), shown on the same card.
  source?: "annotation" | "automatic" | "dictionary" | "term";
  term?: TermEntry;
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
  term: "",
};

function ExampleSentence({ example }: { example: LessonExample }) {
  return <div className="word-card-example">
    <span className="word-card-more">{example.source}</span>
    <p lang="zh">{example.text}</p>
  </div>;
}

type Fit = (value: number) => number;
// Beside, below, above, then the corners: the first spot that covers the fewest other words wins,
// so a pinned card does not hide the line or column the learner is reading.
function leastCovering(anchor: DOMRect, card: DOMRect, fitX: Fit, fitY: Fit, word: HTMLElement) {
  const gap = 8;
  const right = document.documentElement.clientWidth;
  const bottom = window.innerHeight;
  const spots = [
    { left: anchor.right + gap, top: anchor.top },
    { left: anchor.left - card.width - gap, top: anchor.top },
    { left: anchor.left, top: anchor.bottom + gap },
    { left: anchor.left, top: anchor.top - card.height - gap },
    { left: right, top: bottom },
    { left: right, top: 0 },
  ].map(({ left, top }) => ({ left: fitX(left), top: fitY(top) }));
  const root = word.closest(".rich, .chinese-reader, .document-text") ?? document.body;
  const others = Array.from(root.querySelectorAll(".chinese-word, h1, h2, h3"), (el) => el.getBoundingClientRect())
    .filter((rect) => rect.bottom > 0 && rect.top < bottom && rect.width > 0);
  const covers = (spot: { left: number; top: number }) => {
    // The card must not sit on its own word either.
    const hits = (rect: DOMRect) => rect.right > spot.left && rect.left < spot.left + card.width &&
      rect.bottom > spot.top && rect.top < spot.top + card.height;
    return (hits(anchor) ? 1000 : 0) + others.filter(hits).length;
  };
  return spots.reduce((best, spot) => covers(spot) < covers(best) ? spot : best);
}

// Only one card stays pinned across the whole page.
let closePinned: (() => void) | undefined;

export const SentenceReview = createContext<((word: string, hint: string, sentence: string) => void) | undefined>(undefined);

export function ChineseWord({ part, dictionary }: { part: ChineseSegment; dictionary?: ChineseDictionary }) {
  const [mode, setMode] = useState<"closed" | "glance" | "pinned">("closed");
  const word = useRef<HTMLSpanElement>(null);
  const saveSentence = useContext(SentenceReview);
  function keepSentence() {
    const target = word.current;
    if (!target || !saveSentence) return;
    const block = target.closest("p, li, blockquote, td, h1, h2, h3, h4") || target;
    const range = document.createRange();
    range.selectNodeContents(block);
    range.setEndBefore(target);
    const before = range.toString().split(/[。！？!?\n]/u).at(-1) ?? "";
    range.selectNodeContents(block);
    range.setStartAfter(target);
    const after = range.toString().match(/^[^。！？!?\n]*[。！？!?]?/u)?.[0] ?? "";
    saveSentence(part.text, [reading, primary].filter(Boolean).join(" · ") || hint,
      (before.slice(-300) + part.text + after.slice(0, 300)).trim());
    close();
  }
  const card = useRef<HTMLDivElement>(null);
  const keepOnBlur = useRef(false);
  const id = useId();
  const lessonHelp = useContext(ChineseLessonHelp);
  const term = part.term;
  const candidate = term ? undefined : lessonHelp?.get(part.text);
  const authored = part.source === "annotation" ? part.meaning : undefined;
  const normalizedReading = (value: string) => value.normalize("NFC").toLowerCase().replace(/\s+/g, "");
  const lesson = !authored || !candidate?.reading ||
    normalizedReading(candidate.reading) === normalizedReading(part.reading) ? candidate : undefined;
  const bookMeaning = lesson?.meaning;
  const reading = authored ? part.reading : lesson?.reading ?? part.reading;
  const hint = term ? `${term.summary}\n${term.source}` :
    bookMeaning ? `${reading}\n${bookMeaning}\nTextbook vocabulary note` : readingHint(part);
  const pinned = mode === "pinned";
  // A pinned card is read for a while, so it goes where it hides the fewest words.
  const spot = pinned ? leastCovering : undefined;
  const unsure = useUnsureWords().has(part.text);
  const senses = useMemo(() => {
    if (mode === "closed") return [];
    if (term) return [];
    const entries = dictionary?.get(part.text) ?? (part.source === "dictionary" ? part.meaning?.split("\n") : undefined);
    return entries ? rankSenses(entries, reading).map((line) => chineseSense(line, reading)) : [];
  }, [mode, part, dictionary, reading]);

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
      if (card.current?.contains(document.activeElement)) word.current?.focus();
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
      const width = document.documentElement.clientWidth;
      const height = window.innerHeight;
      const fitX = (x: number) => Math.max(margin, Math.min(x, width - origin.width - margin));
      const fitY = (y: number) => Math.max(margin, Math.min(y, height - origin.height - margin));
      let left: number;
      let top: number;
      if (spot) {
        ({ left, top } = spot(anchor, origin, fitX, fitY, target));
      } else {
        left = fitX(anchor.left);
        const above = anchor.top - origin.height - gap;
        top = above >= margin ? above : fitY(anchor.bottom + gap);
      }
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
  }, [mode, senses, spot, lesson, authored]);

  const best = senses[0];
  const examples = lesson?.examples ?? [];
  // Assigned-list number and textbook pattern come from the lesson files, whatever the reading source.
  const assigned = candidate?.assigned;
  const pattern = candidate?.pattern;
  const tags = (
    (assigned || pattern) && (
      <p className="word-card-tags">
        {assigned && <span className="word-card-tag">{`Assigned · #${assigned}`}</span>}
        {pattern && <span className="word-card-tag">{`Pattern · ${pattern.name}${pattern.gloss ? ` (${pattern.gloss})` : ""}`}</span>}
      </p>
    )
  );
  const primary = term?.summary ?? bookMeaning ?? authored ?? best?.text;
  const primarySource = term ? term.source : bookMeaning ? "Textbook vocabulary note" : authored ? "Lesson note" :
    best ? best.fit ? "CC-CEDICT" : `CC-CEDICT · ${best.reading}` : "";
  return (
    <span
      ref={word}
      className={`chinese-word${term ? " term-word" : ""}${pinned ? " active" : ""}`}
      data-unsure={unsure ? "" : undefined}
      tabIndex={0}
      role="button"
      aria-label={`${part.text}: ${hint}`}
      aria-expanded={pinned}
      aria-describedby={mode === "closed" ? undefined : id}
      data-pinyin={hint}
      data-reading-source={part.source}
      data-assigned={candidate?.assigned ? "" : undefined}
      onMouseEnter={() => setMode((now) => now === "closed" ? "glance" : now)}
      onMouseLeave={(e) => {
        const focused = e.currentTarget.matches(":focus-visible");
        setMode((now) => now === "glance" && !focused ? "closed" : now);
      }}
      onFocus={(e) => {
        if (e.currentTarget.matches(":focus-visible")) setMode((now) => now === "closed" ? "glance" : now);
      }}
      onBlur={(e) => {
        if (keepOnBlur.current) keepOnBlur.current = false;
        else if (!card.current?.contains(e.relatedTarget)) close();
      }}
      onClick={toggle}
      onKeyDown={(e) => {
        if (pinned && e.key === "Tab" && !e.shiftKey && e.target === word.current) {
          const firstAction = card.current?.querySelector("button");
          if (firstAction) {
            e.preventDefault();
            firstAction.focus();
          }
        } else if (e.key === "s" || e.key === "S" || e.key === "*") {
          e.preventDefault();
          toggleUnsure(part.text);
        } else if (e.key === "l" || e.key === "L") {
          e.preventDefault();
          (term ? speakTerm : speakChinese)(part.text);
        } else if (e.key === "Enter" || e.key === " ") {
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
          data-pinned={pinned || undefined} data-docked={pinned || undefined}
          // React events cross the portal; a click in the card must not toggle the word.
          onClick={(e) => e.stopPropagation()}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget) && e.relatedTarget !== word.current) close();
            e.stopPropagation();
          }}
          onKeyDown={(e) => {
            if (e.key === "Tab" && e.shiftKey && e.target === card.current?.querySelector("button")) {
              e.preventDefault();
              word.current?.focus();
            } else if (e.key === "Tab" && !e.shiftKey && e.target === card.current?.querySelector("button:last-child")) {
              // Restore the word as the tab origin and let the browser move to the following word.
              word.current?.focus();
              close();
            }
            e.stopPropagation();
          }}>
          <div className="word-card-head">
            <span className="word-card-term" lang={term ? undefined : "zh"}>{term?.term ?? part.text}</span>
            <span className="word-card-reading">{reading}</span>
          </div>
          {tags}
          {primary && (!pinned || bookMeaning || authored || term) && (
            <div>
              <span className="word-card-more">{primarySource}</span>
              <p className="word-card-gloss">{primary}</p>
            </div>
          )}
          {!pinned && (
            <>
              {!primary && <p className="word-card-gloss">No definition available.</p>}
              {examples[0] && <ExampleSentence example={examples[0]} />}
              <p className="word-card-more">{unsure ? "★ Starred. " : ""}Click for details, audio and review.</p>
            </>
          )}
          {pinned && (
            <>
              {bookMeaning && authored && authored !== bookMeaning && (
                <div className="word-card-section">
                  <span className="word-card-more">Lesson note</span>
                  <p>{authored}</p>
                </div>
              )}
              {term && term.details.length > 0 && (
                <dl className="word-card-section word-card-fields">
                  {term.details.map((field) => (
                    <div key={field.label}><dt className="word-card-more">{field.label}</dt><dd>{field.text}</dd></div>
                  ))}
                </dl>
              )}
              {examples.length > 0 && (
                <div className="word-card-section">
                  {examples.map((example) => <ExampleSentence key={example.text} example={example} />)}
                </div>
              )}
              {senses.length > 0 && (
                <div className="word-card-section">
                  <span className="word-card-more">CC-CEDICT · dictionary readings and meanings</span>
                  <ol className="word-card-senses">
                    {senses.map((sense, i) => (
                      <li key={i} data-fit={sense.fit}>
                        {sense.reading && <span className="word-card-sense-reading">{sense.reading}</span>}
                        {sense.text}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
              <div className="word-card-actions">
                <button type="button" onClick={() => (term ? speakTerm : speakChinese)(part.text)}>Listen</button>
                {saveSentence && !term && <button type="button" onClick={keepSentence}>Review this sentence tomorrow</button>}
                <button type="button" aria-pressed={unsure} onClick={() => toggleUnsure(part.text)}>
                  {unsure ? "★ Starred" : "☆ Star to review"}
                </button>
              </div>
              <p className="word-card-more">{!bookMeaning && !term && sourceNote[part.source || "automatic"]} Keys: L listens, S or * stars.</p>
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
      {segments.map((part, i) => part.reading ? <ChineseWord key={i} part={part} dictionary={dictionary} /> : part.text)}
    </div>
  );
}
