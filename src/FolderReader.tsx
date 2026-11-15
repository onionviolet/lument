import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FileText, Folder } from "lucide-react";
import { Rich } from "./ui";
import { PinyinBook } from "./PinyinBook";
import { useReaderZoom } from "./reader-zoom";

export type ReaderState = { folder: string | null; last: string | null };
export type ReaderEntry = { path: string; name: string; directory: boolean };

const pathSeparator = navigator.platform.startsWith("Win") ? /[\\/]/ : "/";

export function FolderReader({
  state,
  change,
  focused,
  toggleFocus,
}: {
  state: ReaderState;
  change: (state: ReaderState) => void;
  focused: boolean;
  toggleFocus: () => void;
}) {
  const reader = window.lumenDesktop!.reader!;
  const [browsing, setBrowsing] = useState(false);
  const [trail, setTrail] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [entries, setEntries] = useState<ReaderEntry[]>([]);
  const [listError, setListError] = useState("");
  const [listing, setListing] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);
  const [actionError, setActionError] = useState("");
  const [picking, setPicking] = useState(false);
  const directory = trail.join("/");
  const rootName = state.folder?.split(pathSeparator).filter(Boolean).at(-1) || "Linked folder";
  const visibleEntries = entries.filter((entry) =>
    entry.name.toLowerCase().includes(query.trim().toLowerCase()),
  );

  useEffect(() => {
    setTrail(state.last?.split(pathSeparator).slice(0, -1) ?? []);
    setQuery("");
  }, [state.folder, state.last]);

  useEffect(() => {
    if (!state.folder) return;
    let active = true;
    setEntries([]);
    setListError("");
    setListing(true);
    void reader
      .list(directory)
      .then(
        (files) => {
          if (active) setEntries(files);
        },
        (message) => {
          if (active) setListError(String(message));
        },
      )
      .finally(() => {
        if (active) setListing(false);
      });
    return () => {
      active = false;
    };
  }, [reader, state.folder, state.last, directory, refreshCount]);

  function browseFolder(next: string[]) {
    setTrail(next);
    setQuery("");
  }

  async function chooseFolder() {
    setActionError("");
    setPicking(true);
    try {
      const next = await reader.choose();
      if (next) {
        browseFolder([]);
        change(next);
      }
    } catch (message) {
      setActionError(String(message));
    } finally {
      setPicking(false);
    }
  }

  async function open(path: string) {
    setActionError("");
    try {
      change(await reader.open(path));
      setBrowsing(false);
    } catch (message) {
      setActionError(String(message));
    }
  }

  return (
    <div className="folder-reader">
      <div className="page-top" hidden={!!state.last && !browsing}>
        <h1>Lesson reader</h1>
        <p className="muted">
          {state.folder ||
            "Link a folder to read its Markdown lessons and pinyin book sections in place."}
        </p>
        <button onClick={chooseFolder} disabled={picking}>
          {state.folder ? "Change linked folder" : "Link lesson folder"}
        </button>
      </div>
      {actionError && <p role="alert">{actionError}</p>}
      {state.folder && (
        <div
          className={`folder-reader-layout${browsing || !state.last ? " is-browsing" : ""}`}
        >
          <nav
            id="linked-lesson-files"
            className="panel"
            aria-label="Lesson files"
            hidden={!!state.last && !browsing}
          >
            <h2>Lesson files</h2>
            <ol className="reader-breadcrumbs" aria-label="Folder path">
              {[rootName, ...trail].map((name, index) => (
                <li key={index}>
                  {index === trail.length ? (
                    <span aria-current="location">{name}</span>
                  ) : (
                    <button className="quiet" onClick={() => browseFolder(trail.slice(0, index))}>{name}</button>
                  )}
                </li>
              ))}
            </ol>
            <label>
              Find in this folder
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
            </label>
            <div className="row wrap">
              {trail.length > 0 && (
                <button onClick={() => browseFolder(trail.slice(0, -1))}>Up one folder</button>
              )}
              <button className="quiet" onClick={() => setRefreshCount((count) => count + 1)}>
                Refresh files
              </button>
            </div>
            {listError && (
              <p role="alert">Can’t read this folder. {listError}</p>
            )}
            {!listing && !listError && !entries.length && (
              <p className="muted">No lessons or pinyin book sections here yet.</p>
            )}
            {!listing && !listError && entries.length > 0 && !visibleEntries.length && (
              <p role="status" className="muted">No names match in this folder.</p>
            )}
            <ul>
              {visibleEntries.map((entry) => (
                <li key={entry.path}>
                  <button
                    className="quiet"
                    aria-current={
                      entry.path === state.last ? "page" : undefined
                    }
                    onClick={() =>
                      entry.directory
                        ? browseFolder([...trail, entry.name])
                        : void open(entry.path)
                    }
                  >
                    {entry.directory ? <Folder size={16} aria-hidden /> : <FileText size={16} aria-hidden />}
                    {entry.directory ? `${entry.name}/` : entry.name.replace(/\.pinyin\.json$/, "")}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          {state.last && (
            <ReaderFile
              key={state.last}
              path={state.last}
              read={reader.read}
              browse={
                <button
                  aria-expanded={browsing}
                  aria-controls="linked-lesson-files"
                  onClick={() => setBrowsing(!browsing)}
                >
                  {browsing ? "Hide lesson files" : "Browse lessons"}
                </button>
              }
              focus={
                <button aria-pressed={focused} onClick={toggleFocus}>
                  {focused ? "Exit focus" : "Focus view"}
                </button>
              }
            />
          )}
        </div>
      )}
    </div>
  );
}

function ReaderFile(props: Parameters<typeof Lesson>[0]) {
  return props.path.endsWith(".pinyin.json") ? <PinyinBook {...props} /> : <Lesson {...props} />;
}

// Read-aloud notes pair each Chinese paragraph with one italicized pinyin paragraph.
function separateSentencePinyin(text: string) {
  const paragraphs = text.split(/\r?\n[\t ]*\r?\n/);
  const visible = paragraphs.filter((paragraph, index) => {
    const italic = /^\*([^*\n]+)\*$/.exec(paragraph.trim());
    const previous = paragraphs[index - 1]?.trim();
    const pinyin = italic?.[1];
    return !(
      pinyin &&
      previous &&
      !previous.startsWith("#") &&
      /\p{Script=Han}/u.test(previous) &&
      !/\p{Script=Han}/u.test(pinyin) &&
      /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i.test(pinyin)
    );
  });
  return visible.length === paragraphs.length ? null : visible.join("\n\n");
}

function Lesson({
  path,
  read,
  browse,
  focus,
}: {
  path: string;
  read: (path: string) => Promise<string>;
  browse: ReactNode;
  focus: ReactNode;
}) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [showSentencePinyin, setShowSentencePinyin] = useState(false);
  const withoutSentencePinyin = useMemo(
    () => separateSentencePinyin(text ?? ""),
    [text],
  );
  const [aid, setAid] = useState(
    () => localStorage.getItem("lumen.folder-reader.aid") !== "off",
  );

  const [size, setSize] = useState(() => {
    const saved = Number(localStorage.getItem("lumen.folder-reader.size"));
    return saved >= 18 && saved <= 38 ? saved : 25;
  });
  const chinese = !!text && /\p{Script=Han}/u.test(text);
  const page = useRef<HTMLElement>(null);
  useReaderZoom(page, (step) => changeSize(step ? step * 2 : 25 - size));
  function changeSize(delta: number) {
    const next = Math.max(18, Math.min(38, size + delta));
    setSize(next);
    localStorage.setItem("lumen.folder-reader.size", String(next));
  }

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    async function refresh() {
      try {
        const content = await read(path);
        if (!active) return;
        setText(content);
        setError("");
      } catch (message) {
        if (!active) return;
        setText(null);
        setError(String(message));
      }
      timer = window.setTimeout(refresh, 1000);
    }
    void refresh();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [path, read]);

  return (
    <div className="lesson-view">
      <div className="lesson-toolbar row wrap" aria-label="Reading controls">
        {browse}
        <button
          aria-label="Smaller reading text"
          disabled={size <= 18}
          onClick={() => changeSize(-2)}
        >
          A−
        </button>
        <button
          aria-label="Larger reading text"
          disabled={size >= 38}
          onClick={() => changeSize(2)}
        >
          A+
        </button>
        <button
          aria-pressed={aid}
          onClick={() => {
            setAid(!aid);
            localStorage.setItem("lumen.folder-reader.aid", aid ? "off" : "on");
          }}
        >
          Chinese reading aid
        </button>
        {withoutSentencePinyin !== null && (
          <button
            aria-pressed={showSentencePinyin}
            onClick={() => setShowSentencePinyin((shown) => !shown)}
          >
            Sentence pinyin
          </button>
        )}
        {focus}
      </div>
      <article
        ref={page}
        className="lesson-reader"
        data-han={chinese || undefined}
        aria-label="Open lesson"
      >
        {error ? (
          <p role="alert">
            Can’t open {path}. Choose another file or restore this one on disk.{" "}
            {error}
          </p>
        ) : text === null ? (
          <p role="status">Opening lesson…</p>
        ) : (
          <div
            className="lesson-page-text"
            style={{ fontSize: chinese ? size : Math.round(size * 0.76) }}
          >
            <Rich
              readingTerms
              text={showSentencePinyin ? text : (withoutSentencePinyin ?? text)}
              chineseReading={aid}
            />
          </div>
        )}
      </article>
    </div>
  );
}
