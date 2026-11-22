import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SectionedLesson } from "./FolderReader";
import { lessonSections, plainHeading } from "./lesson-sections";

const lesson = [
  "# 第十八课 暑假",
  "",
  "*Type: STUDY-AID.*",
  "",
  "## 课文",
  "",
  "七月的北京放了[[暑假]]。",
  "",
  "```md",
  "## Not a heading",
  "```",
  "",
  "## {{生词|shēngcí|new words}} *list*",
  "",
  "Words.",
  "",
  "## 课文",
  "",
  "Again.",
  "",
  "## Terms",
  "",
  "暑假 | summer vacation | shǔjià",
].join("\n");

const render = (props: Partial<Parameters<typeof SectionedLesson>[0]> = {}) =>
  renderToStaticMarkup(
    <SectionedLesson text={lesson} chinese aid={false} size={25} oneSection={false} remember={() => {}} {...props} />,
  );

describe("lesson sections", () => {
  it("splits at ## headings outside code fences with unique keys", () => {
    const sections = lessonSections(lesson);
    expect(sections.map((s) => [s.key, s.title, s.intro])).toEqual([
      ["intro", "第十八课 暑假", true],
      ["课文", "课文", false],
      ["生词 list", "生词 list", false],
      ["课文 (2)", "课文", false],
      ["Terms", "Terms", false],
    ]);
    expect(sections[1].body).toContain("## Not a heading");
    expect(sections[0].titleOnly).toBe(false);
    expect(lessonSections("# Only a title\n\n## A\n\nText")[0].titleOnly).toBe(true);
    expect(plainHeading("[[Note|Shown]] and [link](x) `code`")).toBe("Shown and link code");
  });

  it("lists sections, marks the current one and glosses across sections", () => {
    const html = render();
    expect(html).toContain('aria-label="Lesson sections"');
    expect(html.match(/<li>/g)).toHaveLength(4);
    expect(html).toMatch(/aria-current="location"[^>]*>课文</);
    expect(html.match(/aria-expanded="true"/g)).toHaveLength(4);
    // The Terms section's meaning reaches the word in the text section.
    const text = html.slice(0, html.indexOf("Words."));
    expect(text).toMatch(/role="tooltip"[^>]*>summer vacation/);
  });

  it("resumes at the saved section and can show one section at a time", () => {
    expect(render({ resumeAt: "生词 list" })).toMatch(/aria-current="location"[^>]*>生词 list</);
    const one = render({ resumeAt: "生词 list", oneSection: true });
    expect(one).toContain("Words.");
    expect(one).not.toContain("Again.");
    expect(one).toContain("2 of 4");
    expect(render({ resumeAt: "missing" })).toMatch(/aria-current="location"[^>]*>课文</);
  });

  it("renders a lesson without ## headings as one page", () => {
    const html = render({ text: "# Title\n\nJust text." });
    expect(html).not.toContain("Lesson sections");
    expect(html).toContain("Just text.");
  });
});
