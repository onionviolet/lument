import { beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SectionedLesson } from "./FolderReader";
import { readerPrefs, saveReaderPrefs } from "./reader-prefs";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  });
});

describe("reader preferences per linked folder", () => {
  it("keeps size, theme and paragraph focus separate for each folder", () => {
    expect(readerPrefs("/a")).toEqual({ size: 25, theme: "app", paragraphFocus: false });
    saveReaderPrefs("/a", { size: 31, theme: "sepia", paragraphFocus: true });
    expect(readerPrefs("/a")).toEqual({ size: 31, theme: "sepia", paragraphFocus: true });
    expect(readerPrefs("/b")).toEqual({ size: 25, theme: "app", paragraphFocus: false });
  });

  it("seeds from the earlier global size and ignores invalid values", () => {
    store.set("lumen.folder-reader.size", "29");
    expect(readerPrefs("/new").size).toBe(29);
    store.set("lumen.folder-reader.prefs.v1", JSON.stringify({ "/x": { size: 99, theme: "neon" } }));
    expect(readerPrefs("/x")).toEqual({ size: 29, theme: "app", paragraphFocus: false });
    store.set("lumen.folder-reader.prefs.v1", "not json");
    expect(readerPrefs("/x").theme).toBe("app");
  });
});

describe("reader themes and paragraph focus", () => {
  const render = (props: Partial<Parameters<typeof SectionedLesson>[0]>) =>
    renderToStaticMarkup(
      <SectionedLesson text={"# T\n\n## A\n\n一。\n\n二。"} chinese aid={false} size={25} oneSection={false} remember={() => {}} {...props} />,
    );
  it("marks the article with the chosen theme, or none to follow the app", () => {
    expect(render({ theme: "sepia" })).toContain('data-reader-theme="sepia"');
    expect(render({ theme: "app" })).not.toContain("data-reader-theme");
  });
  it("turns on paragraph focus only when chosen", () => {
    expect(render({ paragraphFocus: true })).toContain("data-paragraph-focus");
    expect(render({})).not.toContain("data-paragraph-focus");
  });
});
