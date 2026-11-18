import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FileText, Folder } from "lucide-react";
import { Rich } from "./ui";
import { PinyinBook } from "./PinyinBook";
import { ChineseLessonHelp, indexLessonHelp, lessonHelpPaths } from "./chinese-lesson-help";
import { useReaderZoom } from "./reader-zoom";
import { fileLabel, groupLessonFiles, lessonSiblings, parseLessonName, partLabel, splitAuthorNotes } from "./lesson-files";
import { starredEntries, type StarredEntry } from "./starred-cards";
import { extractTerms, mergeTerms, TermGlossary, type TermEntry, type TermIndex } from "./term-glossary";
import { useChineseDictionary } from "./chinese-dictionary";
import type { SetData } from "./model";

export type StarredSetActions = {
  add: (title: string, entries: StarredEntry[]) => { set: SetData; added: number } | undefined;
  open: (set: SetData) => void;
};
import { chineseVoices, saveSpeechSettings, speechRates, speechSettings, useUnsureWords } from "./reader-marks";

// Short vocabulary lists flow into columns so a 20-word list fits on one screen.
function markCompactLists(root: HTMLElement) {
  for (const list of root.querySelectorAll<HTMLElement>(".rich ol, .rich ul")) {
    const items = Array.from(list.children);
    const compact = items.length >= 6 && items.every((item) => (item.textContent ?? "").trim().length <= 10);
    if (compact) list.dataset.compact = "";
    else delete list.dataset.compact;
    // Fixed numbers, so the not-sure filter keeps each word's place in the list.
    if (list instanceof HTMLOListElement) {
      items.forEach((item, index) => {
        if (item instanceof HTMLLIElement && !item.hasAttribute("value")) item.value = list.start + index;
      });
    }
  }
}

function SpeechControls() {
  const [voices, setVoices] = useState(chineseVoices);
  const [settings, setSettings] = useState(speechSettings);
  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const sync = () => setVoices(chineseVoices());
    speechSynthesis.addEventListener("voiceschanged", sync);
    return () => speechSynthesis.removeEventListener("voiceschanged", sync);
  }, []);
  function update(voice: string, rate: number) {
    setSettings({ voice, rate });
    saveSpeechSettings(voice, rate);
  }
  if (!voices.length) return null;
  return (
    <>
      <label className="lesson-toolbar-select">
        <span>Voice</span>
        <select value={settings.voice} onChange={(event) => update(event.target.value, settings.rate)}>
          <option value="">Default Chinese</option>
          {voices.map((voice) => (
            <option key={voice.voiceURI} value={voice.voiceURI}>{voice.name} ({voice.lang})</option>
          ))}
        </select>
      </label>
      <label className="lesson-toolbar-select">
        <span>Speed</span>
        <select value={settings.rate} onChange={(event) => update(settings.voice, Number(event.target.value))}>
          {speechRates.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
    </>
  );
}

export type ReaderState = {
  folder: string | null;
  last: string | null;
  recent?: { folder: string; last: string | null }[];
};
export type ReaderEntry = { path: string; name: string; directory: boolean };

const pathSeparator = navigator.platform.startsWith("Win") ? /[\\/]/ : "/";

export function FolderReader({
  state,
  change,
  focused,
  toggleFocus,
  starredSet,
}: {
  state: ReaderState;
  change: (state: ReaderState) => void;
  focused: boolean;
  toggleFocus: () => void;
  starredSet?: StarredSetActions;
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

  async function switchFolder(next: string) {
    setActionError("");
    if (next === "") return void chooseFolder();
    try {
      const state = await reader.switchFolder?.(next);
      if (state) { browseFolder([]); change(state); }
    } catch (message) {
      setActionError(String(message));
    }
  }
  const folderName = (path: string) => path.split(pathSeparator).filter(Boolean).slice(-2).join("/");
  const switcher = state.folder && reader.switchFolder && (
    <label className="reader-folder-switch">
      Folder
      <select value={state.folder} onChange={(event) => void switchFolder(event.target.value)}>
        {[state.folder, ...(state.recent ?? []).map((entry) => entry.folder).filter((folder) => folder !== state.folder)]
          .map((folder) => <option key={folder} value={folder}>{folderName(folder)}</option>)}
        <option value="">Link another folder…</option>
      </select>
    </label>
  );

  async function open(path: string) {
    setActionError("");
    try {
      // The file list stays open so the next lesson is one click away.
      change(await reader.open(path));
    } catch (message) {
      setActionError(String(message));
    }
  }

  function fileButton(entry: ReaderEntry, label: string) {
    return (
      <button
        className="quiet"
        aria-current={entry.path === state.last ? "page" : undefined}
        data-tip={label === entry.name ? undefined : entry.name}
        onClick={() =>
          entry.directory
            ? browseFolder([...trail, entry.name])
            : void open(entry.path)
        }
      >
        {entry.directory ? <Folder size={16} aria-hidden /> : <FileText size={16} aria-hidden />}
        {entry.directory ? `${entry.name}/` : label}
      </button>
    );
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
            {switcher}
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
              {groupLessonFiles(visibleEntries).map((group) =>
                group.kind === "file" ? (
                  <li key={group.entry.path}>{fileButton(group.entry, fileLabel(group.entry.name))}</li>
                ) : (
                  <li key={group.lesson} className="reader-file-group">
                    <span className="reader-file-group-title">{`${group.lesson} ${group.title}`}</span>
                    <ul aria-label={`${group.lesson} ${group.title}`}>
                      {group.entries.map((entry) => (
                        <li key={entry.path}>{fileButton(entry, partLabel(entry.name))}</li>
                      ))}
                    </ul>
                  </li>
                ),
              )}
            </ul>
          </nav>
          {state.last && (
            <ReaderFile
              key={JSON.stringify([state.folder, state.last])}
              list={reader.list}
              openFile={(next) => void open(next)}
              starredSet={starredSet}
              refreshCount={refreshCount}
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

function ReaderFile({
  list, openFile, refreshCount, ...props
}: Parameters<typeof Lesson>[0] & {
  list: (directory: string) => Promise<ReaderEntry[]>;
  openFile: (path: string) => void;
  refreshCount: number;
}) {
  const { path, read } = props;
  const [family, setFamily] = useState<string[]>([]);
  const [terms, setTerms] = useState<TermIndex>();
  // Terms come from the open file, its folder and each folder above it up to the linked folder.
  useEffect(() => {
    if (!/\.(md|markdown)$/i.test(path)) return setTerms(undefined);
    let live = true;
    async function load() {
      const parts = path.split(pathSeparator);
      const directories = parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join("/")).reverse();
      directories.push("");
      const others: Map<string, TermEntry>[] = [];
      for (const directory of [...new Set(directories)]) {
        const files = await list(directory).catch(() => []);
        for (const file of files) {
          if (file.directory || file.path === path || !/\.(md|markdown)$/i.test(file.name)) continue;
          const text = await read(file.path).catch(() => "");
          if (!live) return;
          if (text) others.push(extractTerms(text, file.name.replace(/\.(md|markdown)$/i, "")));
        }
      }
      const own = extractTerms(await read(path).catch(() => ""), parts.at(-1)?.replace(/\.(md|markdown)$/i, "") ?? path);
      if (live) setTerms(mergeTerms(own, others));
    }
    void load();
    return () => { live = false; };
  }, [path, read, list, refreshCount]);
  useEffect(() => {
    const directory = path.split(pathSeparator).slice(0, -1).join("/");
    let live = true;
    list(directory).then(
      (files) => { if (live) setFamily(lessonSiblings(path, files.filter((file) => !file.directory).map((file) => file.path))); },
      () => { if (live) setFamily([]); },
    );
    return () => { live = false; };
  }, [path, list, refreshCount]);
  const [help, setHelp] = useState<ReturnType<typeof indexLessonHelp>>();
  useEffect(() => {
    const directory = path.split(pathSeparator).slice(0, -1).join("/");
    let live = true;
    async function loadHelp() {
      try {
        const siblings = (await list(directory)).filter((file) => !file.directory).map((file) => file.path);
        if (!live) return;
        const { vocabulary, passage, assigned } = lessonHelpPaths(path, siblings);
        if (!vocabulary) return setHelp(undefined);
        // The vocabulary list, read-aloud passage and assigned list feed every hover card in this lesson.
        const [listText, reading, assignedText] = await Promise.all([
          read(vocabulary),
          passage ? read(passage).catch(() => "") : "",
          assigned ? read(assigned).catch(() => "") : "",
        ]);
        if (live) setHelp(indexLessonHelp(listText, reading, assignedText));
      } catch {
        // An unavailable companion leaves the original note and offline dictionary usable.
        if (live) setHelp(undefined);
      }
    }
    if (/^(?:(?:Simplified|Traditional) )?L\d+[_. ]/i.test(path.split(pathSeparator).at(-1) ?? "")) void loadHelp();
    return () => { live = false; };
  }, [path, read, list, refreshCount]);
  const main = path.endsWith(".pinyin.json") ? <PinyinBook {...props} /> : <Lesson {...props} />;
  const tabs = family.length > 1 && (
    <nav className="lesson-tabs" aria-label="Files in this lesson">
      {family.map((file) => (
        <button
          key={file}
          className="quiet"
          aria-current={file === path ? "page" : undefined}
          onClick={() => file !== path && openFile(file)}
        >
          {partLabel(file.split(pathSeparator).at(-1) ?? file)}
        </button>
      ))}
    </nav>
  );
  return (
    <ChineseLessonHelp.Provider value={help}>
      <TermGlossary.Provider value={terms}>
      <div className="reader-file">
      {tabs}
      {main}
      </div>
      </TermGlossary.Provider>
    </ChineseLessonHelp.Provider>
  );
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
  starredSet,
}: {
  path: string;
  read: (path: string) => Promise<string>;
  browse: ReactNode;
  focus: ReactNode;
  starredSet?: StarredSetActions;
}) {
  const help = useContext(ChineseLessonHelp);
  const terms = useContext(TermGlossary);
  const [madeSet, setMadeSet] = useState<{ set: SetData; added: number }>();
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
  const unsureWords = useUnsureWords();
  const unsureHere = useMemo(
    () => (text ? [...unsureWords].filter((word) => text.includes(word)).length : 0),
    [text, unsureWords],
  );
  const [unsureOnly, setUnsureOnly] = useState(false);
  const dictionary = useChineseDictionary(!!starredSet && chinese && unsureHere > 0);
  function makeStarredSet() {
    if (!starredSet || !text) return;
    const words = [...unsureWords].filter((word) => text.includes(word));
    const name = path.split(pathSeparator).at(-1) ?? path;
    const lesson = parseLessonName(name);
    const title = `Starred · ${lesson ? `${lesson.lesson} ${lesson.title}` : fileLabel(name)}`;
    const result = starredSet.add(title, words.map((word) => {
      const term = terms?.get(word.toLowerCase());
      return term ? { term: term.term, definition: term.summary } : starredEntries([word], text, help, dictionary)[0];
    }));
    if (result) setMadeSet(result);
  }
  // Marking a word re-renders this toolbar; the page itself must not remount its words.
  const shown = showSentencePinyin ? text : (withoutSentencePinyin ?? text);
  const body = useMemo(() => {
    const parts = splitAuthorNotes(shown ?? "");
    if (!parts) return <Rich readingTerms text={shown ?? ""} chineseReading={aid} />;
    return (
      <>
        {parts.head && <Rich readingTerms text={parts.head} chineseReading={aid} />}
        <details className="lesson-about">
          <summary>About this file</summary>
          <Rich readingTerms text={parts.about} chineseReading={aid} />
        </details>
        <Rich readingTerms text={parts.body} chineseReading={aid} />
      </>
    );
  }, [shown, aid]);
  const filtering = unsureOnly && unsureHere > 0;
  const page = useRef<HTMLElement>(null);
  useReaderZoom(page, (step) => changeSize(step ? step * 2 : 25 - size));
  function changeSize(delta: number) {
    const next = Math.max(18, Math.min(38, size + delta));
    setSize(next);
    localStorage.setItem("lumen.folder-reader.size", String(next));
    window.dispatchEvent(new Event("lumen-reader-prefs"));
  }
  // Panes open side by side share one text size and reading aid setting.
  useEffect(() => {
    function sync() {
      const saved = Number(localStorage.getItem("lumen.folder-reader.size"));
      if (saved >= 18 && saved <= 38) setSize(saved);
      setAid(localStorage.getItem("lumen.folder-reader.aid") !== "off");
    }
    window.addEventListener("lumen-reader-prefs", sync);
    return () => window.removeEventListener("lumen-reader-prefs", sync);
  }, []);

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

  // Rich can rebuild its lists after the dictionary loads, so watch the page rather than one render.
  useLayoutEffect(() => {
    const root = page.current;
    if (!root) return;
    markCompactLists(root);
    const observer = new MutationObserver(() => markCompactLists(root));
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  return (
    <div className="lesson-view">
      <div className="lesson-toolbar row wrap" aria-label="Reading controls">
        {browse && <div className="toolbar-group">{browse}</div>}
        <div className="toolbar-group" aria-label="Text size">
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
        </div>
        <div className="toolbar-group">
        <button
          aria-pressed={aid}
          onClick={() => {
            setAid(!aid);
            localStorage.setItem("lumen.folder-reader.aid", aid ? "off" : "on");
            window.dispatchEvent(new Event("lumen-reader-prefs"));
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
        {chinese && aid && (
          <button
            aria-pressed={filtering}
            disabled={!unsureHere}
            data-tip={unsureHere ? undefined : "Click a word, then Star to review"}
            onClick={() => setUnsureOnly(!unsureOnly)}
          >
            {`★ Starred only (${unsureHere})`}
          </button>
        )}
        {starredSet && unsureHere > 0 && (
          <button onClick={makeStarredSet} data-tip="Adds this lesson's starred words to a study set">
            Study starred words
          </button>
        )}
        </div>
        {chinese && aid && <div className="toolbar-group"><SpeechControls /></div>}
        {focus && <div className="toolbar-group">{focus}</div>}
      </div>
      {madeSet && starredSet && (
        <p role="status" className="reader-made-set">
          {madeSet.added
            ? `Added ${madeSet.added} word${madeSet.added === 1 ? "" : "s"} to “${madeSet.set.title}”.`
            : `Every starred word is already in “${madeSet.set.title}”.`}{" "}
          <button className="quiet" onClick={() => starredSet.open(madeSet.set)}>Open set</button>
        </p>
      )}
      <article
        ref={page}
        className="lesson-reader"
        data-han={chinese || undefined}
        data-unsure-only={(filtering && aid) || undefined}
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
            {body}
          </div>
        )}
      </article>
    </div>
  );
}
