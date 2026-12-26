import { memo, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronRight, FileText, Folder } from "lucide-react";
import { lessonSections } from "./lesson-sections";
import { readingGlossary } from "./lesson-terms";
import { readerPrefs, saveReaderPrefs, sizeRange, type ReaderPrefs, type ReaderTheme } from "./reader-prefs";
import { Rich } from "./ui";
import { PinyinBook } from "./PinyinBook";
import { ChineseLessonHelp, indexLessonHelp, lessonHelpPaths } from "./chinese-lesson-help";
import { useReaderZoom } from "./reader-zoom";
import { fileLabel, groupLessonFiles, lessonSiblings, parseLessonName, partLabel, splitAuthorNotes } from "./lesson-files";
import { lessonMeanings, starredEntries, type StarredEntry } from "./starred-cards";
import { extractTerms, mergeTerms, TermGlossary, type TermEntry, type TermIndex } from "./term-glossary";
import { useChineseDictionary } from "./chinese-dictionary";
import type { SetData } from "./model";
import type { ReaderDrillPlace } from "./reader-drill";

export type StarredSetActions = {
  add: (title: string, entries: StarredEntry[]) => { set: SetData; added: number } | undefined;
  open: (set: SetData) => void;
  refresh?: (title: string, define: (term: string) => string | undefined) => void;
  drill?: (title: string, entries: StarredEntry[], place: ReaderDrillPlace) => void;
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
  returnPlace,
  practiceOpen,
}: {
  state: ReaderState;
  change: (state: ReaderState) => void;
  focused: boolean;
  toggleFocus: () => void;
  starredSet?: StarredSetActions;
  returnPlace?: ReaderDrillPlace;
  practiceOpen?: boolean;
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
              returnPlace={returnPlace}
              practiceOpen={practiceOpen}
              refreshCount={refreshCount}
              folder={state.folder}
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

function starredTitle(path: string) {
  const name = path.split(pathSeparator).at(-1) ?? path;
  const lesson = parseLessonName(name);
  return `Starred · ${lesson ? `${lesson.lesson} ${lesson.title}` : fileLabel(name)}`;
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
  // Cards are corrected only once every source of meanings has loaded; a missing word list
  // must not make the note's older gloss look like a correction.
  const [helpLoaded, setHelpLoaded] = useState(false);
  useEffect(() => {
    const directory = path.split(pathSeparator).slice(0, -1).join("/");
    let live = true;
    async function loadHelp() {
      try {
        const siblings = (await list(directory)).filter((file) => !file.directory).map((file) => file.path);
        if (!live) return;
        const { vocabulary, passage, assigned } = lessonHelpPaths(path, siblings);
        if (!vocabulary) {
          setHelp(undefined);
          return setHelpLoaded(true);
        }
        // The vocabulary list, read-aloud passage and assigned list feed every hover card in this lesson.
        const [listText, reading, assignedText] = await Promise.all([
          read(vocabulary),
          passage ? read(passage).catch(() => "") : "",
          assigned ? read(assigned).catch(() => "") : "",
        ]);
        if (!live) return;
        setHelp(indexLessonHelp(listText, reading, assignedText));
        setHelpLoaded(true);
      } catch {
        // An unavailable companion leaves the original note and offline dictionary usable.
        if (live) setHelp(undefined);
      }
    }
    if (/^(?:(?:Simplified|Traditional) )?L\d+[_. ]/i.test(path.split(pathSeparator).at(-1) ?? "")) void loadHelp();
    else setHelpLoaded(true);
    return () => { live = false; };
  }, [path, read, list, refreshCount]);
  // The other files that feed the same card set. Unread ones leave the cards alone.
  const [others, setOthers] = useState<string[]>();
  useEffect(() => {
    const directory = path.split(pathSeparator).slice(0, -1).join("/");
    let live = true;
    async function load() {
      try {
        const siblings = (await list(directory)).filter((file) => !file.directory && file.path !== path &&
          /\.(md|markdown)$/i.test(file.name) && starredTitle(file.path) === starredTitle(path));
        const texts = await Promise.all(siblings.map((file) => read(file.path)));
        if (live) setOthers(texts);
      } catch {
        if (live) setOthers(undefined);
      }
    }
    void load();
    return () => { live = false; };
  }, [path, read, list, refreshCount]);
  const main = path.endsWith(".pinyin.json") ? <PinyinBook {...props} resumeAt={savedSection(props.folder, path)} remember={(page) => saveSection(props.folder, path, page)} /> : <Lesson {...props} siblingTexts={helpLoaded && terms ? others : undefined} />;
  const tabs = family.length > 1 && (
    <nav className="lesson-tabs workspace-tabs" aria-label="Files in this lesson">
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

const themeAttribute = (theme: ReaderTheme) => (theme === "app" ? undefined : theme);
// Top-level blocks of each rendered section, with list items counted separately.
const paragraphBlocks = ".rich > :not(ul, ol, hr), .rich > :is(ul, ol) > li";

// The last section read in each lesson, per linked folder. Per device, not in backups.
const sectionKey = "lumen.folder-reader.sections.v1";
function savedSection(folder: string, path: string): string | undefined {
  try {
    return JSON.parse(localStorage.getItem(sectionKey) || "{}")[`${folder}\u0000${path}`];
  } catch {
    return undefined;
  }
}
function saveSection(folder: string, path: string, key: string) {
  try {
    const all: Record<string, string> = JSON.parse(localStorage.getItem(sectionKey) || "{}");
    const id = `${folder}\u0000${path}`;
    delete all[id];
    all[id] = key;
    const entries = Object.entries(all).slice(-200);
    localStorage.setItem(sectionKey, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Resume is a convenience; reading still works without storage.
  }
}

function Lesson({
  folder,
  path,
  read,
  browse,
  focus,
  starredSet,
  returnPlace,
  practiceOpen,
  siblingTexts,
}: {
  // Set once every source of meanings has loaded.
  siblingTexts?: string[];
  folder: string;
  path: string;
  read: (path: string) => Promise<string>;
  browse: ReactNode;
  focus: ReactNode;
  starredSet?: StarredSetActions;
  returnPlace?: ReaderDrillPlace;
  practiceOpen?: boolean;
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
  const [oneSection, setOneSection] = useState(
    () => localStorage.getItem("lumen.folder-reader.one-section") === "on",
  );

  // Size, theme and paragraph focus belong to the linked folder.
  const [prefs, setPrefs] = useState(() => readerPrefs(folder));
  const { size, theme, paragraphFocus } = prefs;
  function change(patch: Partial<ReaderPrefs>) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    saveReaderPrefs(folder, next);
    window.dispatchEvent(new Event("lumen-reader-prefs"));
  }
  const chinese = !!text && /\p{Script=Han}/u.test(text);
  const unsureWords = useUnsureWords();
  const unsureHere = useMemo(
    () => (text ? [...unsureWords].filter((word) => text.includes(word)).length : 0),
    [text, unsureWords],
  );
  const [unsureOnly, setUnsureOnly] = useState(false);
  const dictionary = useChineseDictionary(!!starredSet && chinese && unsureHere > 0);
  // Carry a corrected meaning to cards already made from this lesson.
  const refreshCards = useRef(starredSet?.refresh);
  refreshCards.current = starredSet?.refresh;
  useEffect(() => {
    if (!text || !siblingTexts) return;
    refreshCards.current?.(starredTitle(path), lessonMeanings([text, ...siblingTexts], help, terms));
  }, [text, siblingTexts, help, terms, path]);
  function useStarredSet(drill = false) {
    if (!starredSet || !text) return;
    const words = [...unsureWords].filter((word) => text.includes(word));
    const title = starredTitle(path);
    const entries = words.map((word) => {
      const term = terms?.get(word.toLowerCase());
      return term ? { term: term.term, definition: term.summary } : starredEntries([word], text, help, dictionary)[0];
    });
    if (drill && starredSet.drill) {
      const id = page.current?.querySelector('.lesson-sections-nav [aria-current="location"]')?.getAttribute("aria-controls");
      const section = id ? document.getElementById(id)?.closest<HTMLElement>("[data-section]") : undefined;
      starredSet.drill(title, entries, {
        folder, path, scroll: window.scrollY,
        section: section?.dataset.section,
        sectionTop: section?.getBoundingClientRect().top,
      });
      return;
    }
    const result = starredSet.add(title, entries);
    if (result) setMadeSet(result);
  }
  // Marking a word re-renders this toolbar; the page itself must not remount its words.
  const shown = showSentencePinyin ? text : (withoutSentencePinyin ?? text);
  const filtering = unsureOnly && unsureHere > 0;
  const resumePlace = returnPlace?.folder === folder && returnPlace.path === path ? returnPlace : undefined;
  const rememberSection = useCallback((key: string) => saveSection(folder, path, key), [folder, path]);
  const page = useRef<HTMLDivElement>(null);
  useReaderZoom(page, (step) => changeSize(step ? step * 2 : 25 - size));
  function changeSize(delta: number) {
    change({ size: Math.max(sizeRange.min, Math.min(sizeRange.max, size + delta)) });
  }
  // Panes open side by side share one text size and reading aid setting.
  useEffect(() => {
    function sync() {
      setPrefs(readerPrefs(folder));
      setAid(localStorage.getItem("lumen.folder-reader.aid") !== "off");
    }
    window.addEventListener("lumen-reader-prefs", sync);
    return () => window.removeEventListener("lumen-reader-prefs", sync);
  }, [folder]);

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
    <div className="lesson-view" ref={page} data-unsure-only={(filtering && aid) || undefined}>
      <div className="lesson-toolbar workspace-toolbar" role="group" aria-label="Reading controls">
        <div className="workspace-toolbar-actions">
          {browse}
          <div className="toolbar-group" role="group" aria-label="Text size">
            <button
              aria-label="Smaller reading text"
              disabled={size <= sizeRange.min}
              onClick={() => changeSize(-2)}
            >
              A−
            </button>
            <button
              aria-label="Larger reading text"
              disabled={size >= sizeRange.max}
              onClick={() => changeSize(2)}
            >
              A+
            </button>
          </div>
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
        </div>
        {(starredSet?.drill && practiceOpen || starredSet && unsureHere > 0) && (
          <div className="workspace-toolbar-actions reader-practice-actions">
            {starredSet?.drill && (
              <button className="primary" onClick={() => useStarredSet(true)} data-tip="Practice in Learn and return to this lesson">
                {practiceOpen ? "Resume starred practice" : "Practice starred words"}
              </button>
            )}
            {starredSet && unsureHere > 0 && (
              <button className="quiet" onClick={() => useStarredSet()} aria-label="Save starred words to a set">
                Save to set
              </button>
            )}
          </div>
        )}
        {focus}
        <details className="lesson-display">
          <summary>Reading options</summary>
          <div className="row wrap">
            {chinese && aid && <SpeechControls />}
            <button
              aria-pressed={oneSection}
              onClick={() => {
                setOneSection(!oneSection);
                localStorage.setItem("lumen.folder-reader.one-section", oneSection ? "off" : "on");
              }}
            >
              One section at a time
            </button>
            <button
              aria-pressed={paragraphFocus}
              onClick={() => change({ paragraphFocus: !paragraphFocus })}
            >
              Paragraph focus
            </button>
            <label className="lesson-theme">
              Reading theme
              <select
                value={theme}
                onChange={(event) => change({ theme: event.target.value as ReaderTheme })}
              >
                <option value="app">Match app</option>
                <option value="light">Light</option>
                <option value="sepia">Sepia</option>
                <option value="dark">Dark</option>
              </select>
            </label>
          </div>
        </details>
      </div>
      {madeSet && starredSet && (
        <p role="status" className="reader-made-set">
          {madeSet.added
            ? `Added ${madeSet.added} word${madeSet.added === 1 ? "" : "s"} to “${madeSet.set.title}”.`
            : `Every starred word is already in “${madeSet.set.title}”.`}{" "}
          <button className="quiet" onClick={() => starredSet.open(madeSet.set)}>Open set</button>
        </p>
      )}
      {error ? (
        <article className="lesson-reader" data-reader-theme={themeAttribute(theme)} aria-label="Open lesson">
          <p role="alert">
            Can’t open {path}. Choose another file or restore this one on disk.{" "}
            {error}
          </p>
        </article>
      ) : shown === null ? (
        <article className="lesson-reader" data-reader-theme={themeAttribute(theme)} aria-label="Open lesson">
          <p role="status">Opening lesson…</p>
        </article>
      ) : (
        <SectionedLesson
          key={path}
          text={shown}
          chinese={chinese}
          aid={aid}
          size={size}
          theme={theme}
          paragraphFocus={paragraphFocus}
          oneSection={oneSection}
          resumeAt={resumePlace?.section ?? savedSection(folder, path)}
          resumePlace={resumePlace}
          remember={rememberSection}
        />
      )}
    </div>
  );
}

export const SectionedLesson = memo(function SectionedLesson({
  text,
  chinese,
  aid,
  size,
  theme = "app",
  paragraphFocus = false,
  oneSection,
  resumeAt,
  resumePlace,
  remember,
}: {
  text: string;
  chinese: boolean;
  aid: boolean;
  size: number;
  theme?: ReaderTheme;
  paragraphFocus?: boolean;
  oneSection: boolean;
  resumeAt?: string;
  resumePlace?: ReaderDrillPlace;
  remember: (key: string) => void;
}) {
  const authorNotes = useMemo(() => splitAuthorNotes(text), [text]);
  const sections = useMemo(
    () => lessonSections(authorNotes ? [authorNotes.head, authorNotes.body].filter(Boolean).join("\n\n") : text),
    [text, authorNotes],
  );
  const glossary = useMemo(() => readingGlossary(text), [text]);
  const listed = sections.filter((section) => !section.titleOnly);
  const sectioned = sections.some((section) => !section.intro);
  const [current, setCurrent] = useState(() =>
    listed.some((section) => section.key === resumeAt) ? resumeAt! : listed[0]?.key,
  );
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const article = useRef<HTMLElement>(null);
  const scrollTarget = useRef<string | undefined>(!resumePlace && current !== listed[0]?.key ? current : undefined);
  // A chosen section stays current while its own jump scrolls, even when the end
  // of a short lesson cannot bring it to the top.
  const chosenAt = useRef(scrollTarget.current || resumePlace ? Date.now() : 0);
  const baseId = useId();
  const sectionId = (key: string) => `${baseId}-${listed.findIndex((s) => s.key === key)}`;
  const shownKey = listed.some((section) => section.key === current) ? current : listed[0]?.key;

  useLayoutEffect(() => {
    if (!resumePlace) return;
    const section = resumePlace.section && article.current?.querySelector<HTMLElement>(
      `[data-section="${CSS.escape(resumePlace.section)}"]`);
    const top = section && typeof resumePlace.sectionTop === "number"
      ? window.scrollY + section.getBoundingClientRect().top - resumePlace.sectionTop
      : resumePlace.scroll;
    window.scrollTo(0, top);
  }, [resumePlace]);

  // Resume and side-list jumps scroll after the section has rendered.
  useEffect(() => {
    const key = scrollTarget.current;
    if (!key || oneSection) return;
    scrollTarget.current = undefined;
    article.current
      ?.querySelector<HTMLElement>(`[data-section="${CSS.escape(key)}"]`)
      ?.scrollIntoView({ block: "start" });
  });

  useEffect(() => {
    if (shownKey) remember(shownKey);
  }, [shownKey]);

  // Track the section at the reading line while scrolling continuous text.
  useEffect(() => {
    if (oneSection || !sectioned) return;
    let frame = 0;
    const track = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (Date.now() - chosenAt.current < 800) return;
        const line = window.innerHeight * 0.3;
        let found: string | undefined;
        for (const element of article.current?.querySelectorAll<HTMLElement>("[data-section]") ?? []) {
          if (element.getBoundingClientRect().top <= line) found = element.dataset.section;
        }
        const key = found && listed.some((s) => s.key === found) ? found : listed[0]?.key;
        if (key) setCurrent(key);
      });
    };
    document.addEventListener("scroll", track, { capture: true, passive: true });
    window.addEventListener("resize", track);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("scroll", track, { capture: true });
      window.removeEventListener("resize", track);
    };
  }, [oneSection, sectioned, sections]);

  // Paragraph focus: the block at the reading line, or the one last clicked, stays
  // at full strength while the rest dim.
  useEffect(() => {
    const root = article.current;
    if (!paragraphFocus || !root) return;
    const blocks = () => [...root.querySelectorAll<HTMLElement>(paragraphBlocks)];
    const mark = (target?: HTMLElement) => {
      for (const block of blocks()) block.toggleAttribute("data-current-paragraph", block === target);
    };
    let frame = 0;
    let clickedAt = 0;
    const updateFocus = () => {
      if (Date.now() - clickedAt < 400) return;
      const line = window.innerHeight * 0.35;
      let best: HTMLElement | undefined;
      let distance = Infinity;
      for (const block of blocks()) {
        const rect = block.getBoundingClientRect();
        if (!rect.height) continue;
        const away = rect.top > line ? rect.top - line : rect.bottom < line ? line - rect.bottom : 0;
        if (away < distance) [best, distance] = [block, away];
      }
      mark(best);
    };
    const follow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(updateFocus);
    };
    const click = (event: MouseEvent) => {
      const block = (event.target as Element).closest<HTMLElement>(paragraphBlocks);
      if (block && root.contains(block)) {
        clickedAt = Date.now();
        mark(block);
      }
    };
    updateFocus();
    root.addEventListener("click", click);
    document.addEventListener("scroll", follow, { capture: true, passive: true });
    window.addEventListener("resize", follow);
    return () => {
      cancelAnimationFrame(frame);
      mark(undefined);
      root.removeEventListener("click", click);
      document.removeEventListener("scroll", follow, { capture: true });
      window.removeEventListener("resize", follow);
    };
  }, [paragraphFocus, text, oneSection, shownKey, collapsed]);

  function jump(key: string) {
    chosenAt.current = Date.now();
    setCurrent(key);
    setCollapsed((all) => {
      if (!all.has(key)) return all;
      const next = new Set(all);
      next.delete(key);
      return next;
    });
    if (oneSection) article.current?.scrollIntoView({ block: "start" });
    else scrollTarget.current = key;
  }

  function toggle(key: string) {
    setCollapsed((all) => {
      const next = new Set(all);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const about = authorNotes && (
    <details className="lesson-about">
      <summary>About this file</summary>
      <Rich glossary={glossary} readingTerms text={authorNotes.about} chineseReading={aid} />
    </details>
  );
  const style = { fontSize: chinese ? size : Math.round(size * 0.76) };
  if (!sectioned)
    return (
      <article
        className="lesson-reader"
        data-han={chinese || undefined}
        data-reader-theme={themeAttribute(theme)}
        data-paragraph-focus={paragraphFocus || undefined}
        aria-label="Open lesson"
        ref={article}
      >
        <div className="lesson-page-text" style={style}>
          {authorNotes ? (
            <>
              {authorNotes.head && <Rich glossary={glossary} readingTerms text={authorNotes.head} chineseReading={aid} />}
              {about}
              <Rich glossary={glossary} readingTerms text={authorNotes.body} chineseReading={aid} />
            </>
          ) : <Rich glossary={glossary} readingTerms text={text} chineseReading={aid} />}
        </div>
      </article>
    );

  const index = listed.findIndex((section) => section.key === shownKey);
  const anyOpen = listed.some((section) => !section.intro && !collapsed.has(section.key));
  return (
    <div className="lesson-sectioned">
      <nav className="lesson-sections-nav" aria-label="Lesson sections">
        <div className="row wrap">
          <h2>Sections</h2>
          {!oneSection && (
            <button
              className="quiet"
              onClick={() =>
                setCollapsed(anyOpen ? new Set(listed.filter((s) => !s.intro).map((s) => s.key)) : new Set())
              }
            >
              {anyOpen ? "Collapse all" : "Expand all"}
            </button>
          )}
        </div>
        <ol>
          {listed.map((section) => (
            <li key={section.key}>
              <button
                className="quiet"
                aria-current={section.key === shownKey ? "location" : undefined}
                aria-controls={sectionId(section.key)}
                onClick={() => jump(section.key)}
              >
                {section.title}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <article
        className="lesson-reader"
        data-han={chinese || undefined}
        data-one-section={oneSection || undefined}
        data-reader-theme={themeAttribute(theme)}
        data-paragraph-focus={paragraphFocus || undefined}
        aria-label="Open lesson"
        ref={article}
      >
        <div className="lesson-page-text" style={style}>
          {sections.map((section, at) => {
            if (oneSection && !section.titleOnly && section.key !== shownKey) return at === 0 ? about : null;
            const open = section.intro || !collapsed.has(section.key);
            const id = section.titleOnly ? undefined : sectionId(section.key);
            return (
              <section
                key={section.key}
                className={section.intro ? "lesson-intro" : "lesson-section"}
                data-section={section.titleOnly ? undefined : section.key}
                aria-labelledby={section.intro ? undefined : `${id}-heading`}
              >
                {!section.intro && (
                  <h2 className="lesson-section-heading" id={`${id}-heading`}>
                    <button aria-expanded={open} aria-controls={id} onClick={() => toggle(section.key)}>
                      <ChevronRight size={18} aria-hidden className="lesson-section-chevron" />
                      {section.title}
                    </button>
                  </h2>
                )}
                <div id={id} className="lesson-section-body" hidden={!open}>
                  <Rich glossary={glossary} readingTerms text={section.body} chineseReading={aid} />
                  {at === 0 && about}
                </div>
              </section>
            );
          })}
        </div>
        {oneSection && listed.length > 1 && (
          <div className="lesson-section-steps row wrap">
            <button disabled={index <= 0} onClick={() => jump(listed[index - 1].key)}>
              Previous section
            </button>
            <span className="muted" role="status">
              {index + 1} of {listed.length}
            </span>
            <button disabled={index >= listed.length - 1} onClick={() => jump(listed[index + 1].key)}>
              Next section
            </button>
          </div>
        )}
      </article>
    </div>
  );
});
