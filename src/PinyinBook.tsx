import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChineseWord, chineseSegments } from "./ChineseReader";
import { useChineseDictionary, type ChineseDictionary } from "./chinese-dictionary";
import { nextZoom, useReaderZoom, type ZoomStep } from "./reader-zoom";

type Box = [left: number, top: number, width: number, height: number];
type Line = { text: string; boxes: (Box | null)[] };
type Page = { number: number; image: string; lines: Line[] };
type Chapter = { title: string; pages: Page[] };

function parseChapter(text: string): Chapter {
  const chapter = JSON.parse(text) as Chapter;
  if (
    typeof chapter?.title !== "string" ||
    !Array.isArray(chapter.pages) || !chapter.pages.length ||
    chapter.pages.some((page) =>
      !Number.isSafeInteger(page?.number) || typeof page.image !== "string" ||
      !/^[A-Za-z0-9+/]+=*$/.test(page.image) || !Array.isArray(page.lines) ||
      page.lines.some((line: Line) =>
        typeof line?.text !== "string" || !Array.isArray(line.boxes) ||
        line.boxes.some((box) => box !== null &&
          (!Array.isArray(box) || box.length !== 4 || box.some((value) => !Number.isFinite(value)))
        )
      )
    )
  ) {
    throw new Error("This pinyin book section is invalid.");
  }
  return chapter;
}

const graphemes = new Intl.Segmenter("zh", { granularity: "grapheme" });

const zoomLevels = [1, 1.25, 1.5, 2, 2.5, 3];

function pageWords(page: Page, dictionary?: ChineseDictionary) {
  return page.lines.flatMap(({ text, boxes }) => {
    let offset = 0;
    return chineseSegments(text, dictionary).flatMap((part) => {
      const length = Array.from(graphemes.segment(part.text)).length;
      const positions = boxes.slice(offset, offset + length).filter((box): box is Box => box !== null);
      offset += length;
      if (!part.reading || !positions.length) return [];
      const left = Math.min(...positions.map(([x]) => x));
      const top = Math.min(...positions.map(([, y]) => y));
      const right = Math.max(...positions.map(([x, , width]) => x + width));
      const bottom = Math.max(...positions.map(([, y, , height]) => y + height));
      if (left < 0 || top < 0 || right > 1 || bottom > 1 || right <= left || bottom <= top) return [];
      return [{ part, left, top, width: right - left, height: bottom - top }];
    });
  });
}

export function PinyinBook({ path, read, browse, focus, resumeAt, remember }: {
  path: string;
  /** The printed page last open in this file. */
  resumeAt?: string;
  remember?: (page: string) => void;
  read: (path: string) => Promise<string>;
  browse: ReactNode;
  focus: ReactNode;
}) {
  const [chapter, setChapter] = useState<Chapter>();
  const [error, setError] = useState("");
  const [index, setIndex] = useState(0);
  const resumed = useRef(resumeAt);
  const [aid, setAid] = useState(true);
  const toolbar = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(() => {
    const saved = Number(localStorage.getItem("lumen.pinyin-book.zoom"));
    return zoomLevels.includes(saved) ? saved : 1;
  });
  function stepZoom(step: ZoomStep) {
    const next = nextZoom(zoomLevels, zoom, step, 1);
    setZoom(next);
    localStorage.setItem("lumen.pinyin-book.zoom", String(next));
  }
  useReaderZoom(scroller, stepZoom);

  useEffect(() => {
    let active = true;
    void read(path).then((text) => {
      if (!active) return;
      const opened = parseChapter(text);
      setChapter(opened);
      setIndex(Math.max(0, opened.pages.findIndex(({ number }) => String(number) === resumed.current)));
    }).catch((message) => {
      if (active) setError(String(message));
    });
    return () => { active = false; };
  }, [path, read]);

  const page = chapter?.pages[index];
  const dictionary = useChineseDictionary(aid);
  const words = useMemo(() => page && aid ? pageWords(page, dictionary) : [], [page, aid, dictionary]);

  function turn(next: number, fromBottom = false) {
    setIndex(next);
    resumed.current = String(chapter!.pages[next].number);
    remember?.(resumed.current);
    if (fromBottom) {
      toolbar.current?.scrollIntoView({ block: "start" });
      toolbar.current?.focus({ preventScroll: true });
    }
  }

  const previous = (fromBottom = false) => (
    <button disabled={index === 0} onClick={() => turn(index - 1, fromBottom)}>Previous page</button>
  );
  const next = (fromBottom = false) => (
    <button disabled={!chapter || index + 1 >= chapter.pages.length} onClick={() => turn(index + 1, fromBottom)}>Next page</button>
  );

  return (
    <div className="lesson-view pinyin-book">
      <div className="lesson-toolbar row wrap" aria-label="Reading controls" ref={toolbar} tabIndex={-1}>
        {browse}
        <button aria-pressed={aid} onClick={() => setAid(!aid)}>Chinese reading aid</button>
        <span className="row" role="group" aria-label="Page zoom">
          <button aria-label="Zoom out" disabled={zoom <= 1} onClick={() => stepZoom(-1)}>−</button>
          <button aria-label="Reset zoom" disabled={zoom === 1} onClick={() => stepZoom(0)}>{Math.round(zoom * 100)}%</button>
          <button aria-label="Zoom in" disabled={zoom >= 3} onClick={() => stepZoom(1)}>+</button>
        </span>
        {focus}
      </div>
      {error ? <p role="alert">Can’t open {path}. {error}</p> :
        !chapter || !page ? <p role="status">Opening book section…</p> : (
          <article aria-label="Open book section">
            <h1>{chapter.title}</h1>
            <div className="lesson-toolbar row wrap">
              {previous()}
              <label>Printed page{" "}
                <select value={index} onChange={(event) => turn(Number(event.target.value))}>
                  {chapter.pages.map(({ number }, i) => <option key={i} value={i}>{number}</option>)}
                </select>
              </label>
              {next()}
            </div>
            <div className="pinyin-book-scroll" ref={scroller}>
            <div className="pinyin-book-page" key={index} style={{ width: `${zoom * 100}%` }}>
              <img src={`data:image/jpeg;base64,${page.image}`} alt={`Textbook scan, printed page ${page.number}`} />
              {words.map(({ part, left, top, width, height }, i) => (
                <div className="pinyin-book-hotspot" key={i}
                  style={{ left: `${left * 100}%`, top: `${top * 100}%`, width: `${width * 100}%`, height: `${height * 100}%` }}>
                  <ChineseWord part={part} />
                </div>
              ))}
            </div>
            </div>
            <div className="lesson-toolbar row wrap">
              {previous(true)}
              <span aria-live="polite">Page {page.number}</span>
              {next(true)}
            </div>
          </article>
        )}
    </div>
  );
}
