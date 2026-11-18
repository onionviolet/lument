import { describe, expect, it } from "vitest";
import { fileLabel, groupLessonFiles, lessonSiblings, partLabel, splitAuthorNotes } from "./lesson-files";

const entry = (name: string, directory = false) => ({ name, path: name, directory });

describe("lesson file names", () => {
  it("reads the lesson, title and part", () => {
    expect(fileLabel("L18_暑假大学生在做什么_朗读文本_悬停.md")).toBe("L18 暑假大学生在做什么 · 朗读文本 · 悬停");
    expect(partLabel("L19_考试的枪手问题_Canvas词汇.md")).toBe("Canvas词汇");
    expect(partLabel("L01_刚到中国.md")).toBe("Notes");
    expect(fileLabel("Simplified L19.pinyin.json")).toBe("Simplified L19");
    expect(fileLabel("README.md")).toBe("README");
  });

  it("groups two or more files of one lesson where the first one sits", () => {
    const groups = groupLessonFiles([
      entry("_tmp", true), entry("L01_刚到中国.md"), entry("L19_考_Canvas词汇.md"), entry("L19_考_练习.md"), entry("README.md"),
    ]);
    expect(groups.map((group) => group.kind === "file" ? group.entry.name : `${group.lesson}:${group.entries.length}`))
      .toEqual(["_tmp", "L01_刚到中国.md", "L19:2", "README.md"]);
  });

  it("finds one lesson's files in the same folder only", () => {
    expect(lessonSiblings("a/L19_x_练习.md", ["a/L19_x_练习.md", "a/L19_x_词汇.md", "a/L18_y.md", "a/b/L19_z.md"]))
      .toEqual(["a/L19_x_练习.md", "a/L19_x_词汇.md"]);
  });
});

describe("author notes", () => {
  it("folds the type, source and usage lines under the title", () => {
    const parts = splitAuthorNotes("# 第十八课\n\n*Type: STUDY-AID. Audience: HUMAN-FACING.*\n\n来源：课本\n\n用法：悬停\n\n## 课文\n\n七月的北京。\n\n用法：stays in the body");
    expect(parts).toEqual({
      head: "# 第十八课",
      about: "*Type: STUDY-AID. Audience: HUMAN-FACING.*\n\n来源：课本\n\n用法：悬停",
      body: "## 课文\n\n七月的北京。\n\n用法：stays in the body",
    });
  });

  it("folds YAML front matter", () => {
    expect(splitAuthorNotes("---\naudience: agents\ntype: CURRENT-STATE\n---\n\n# Shock\n\nText.")).toEqual({
      head: "# Shock", about: "audience: agents\ntype: CURRENT-STATE", body: "Text.",
    });
  });

  it("leaves files without author notes alone", () => {
    expect(splitAuthorNotes("# Title\n\nHover a word.")).toBeNull();
  });
});
