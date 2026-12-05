import { describe, expect, it } from "vitest";
import { indexLessonHelp, lessonHelpPaths } from "./chinese-lesson-help";

describe("lesson help", () => {
  it("finds the assigned list beside the vocabulary file", () => {
    const files = ["d/L19_x_词汇句型_悬停.md", "d/L19_x_朗读文本_悬停.md", "d/L19_x_Canvas词汇.md"];
    expect(lessonHelpPaths("d/L19_x_朗读文本_悬停.md", files)).toEqual({
      vocabulary: "d/L19_x_词汇句型_悬停.md", passage: "d/L19_x_朗读文本_悬停.md", assigned: "d/L19_x_Canvas词汇.md",
    });
  });

  it("tags assigned words and the words that head a pattern", () => {
    const vocabulary = [
      "## 词汇", "{{毫无|háowú|not at all}}、{{处理|chǔlǐ|handle}}",
      "## 句型", "**毫无 n.** (no ... at all)", "他对这件事{{毫无|háowú|not at all}}兴趣。", "**A 又称 B** (A is also called B)", "纽约又称大苹果。",
    ].join("\n\n");
    const index = indexLessonHelp(vocabulary, "", "1. {{枪手|qiāng shǒu|hired exam-taker}}\n2. {{处理|chǔ lǐ|handle}}");
    expect(index.get("毫无")?.pattern).toEqual({ name: "毫无 n.", gloss: "no ... at all" });
    expect(index.get("又称")?.pattern?.name).toBe("A 又称 B");
    expect(index.get("处理")?.assigned).toBe(2);
    expect(index.get("处理")?.meaning).toBe("handle");
    expect(index.get("毫无")?.assigned).toBeUndefined();
  });
});

describe("lesson help for a plain 词汇 word list", () => {
  const files = ["d/L21_y_词汇_悬停.md", "d/L21_y_朗读文本_悬停.md"];

  it("pairs a reading with a 词汇-only word list", () => {
    expect(lessonHelpPaths("d/L21_y_朗读文本_悬停.md", files)).toEqual({
      vocabulary: "d/L21_y_词汇_悬停.md", passage: "d/L21_y_朗读文本_悬停.md", assigned: undefined,
    });
    expect(lessonHelpPaths("d/L21_y_词汇_悬停.md", files).vocabulary).toBe("d/L21_y_词汇_悬停.md");
  });

  it("prefers the 词汇句型 list when a lesson has both", () => {
    const both = ["d/L21_y_词汇_悬停.md", "d/L21_y_词汇句型_悬停.md", "d/L21_y_朗读文本_悬停.md"];
    expect(lessonHelpPaths("d/L21_y_朗读文本_悬停.md", both).vocabulary).toBe("d/L21_y_词汇句型_悬停.md");
  });

  it("reads every list in a word file that has no 词汇 heading", () => {
    const vocabulary = [
      "# SYNTHETIC lesson", "Hover a word.",
      "## Teacher's list", "{{关怀|guānhuái|show care for}}、{{暂时|zànshí|for the time being}}",
      "## Full textbook list", "{{关怀|guānhuái|show care for}}、{{寻找|xúnzhǎo|look for}}",
    ].join("\n\n");
    const passage = "## 课文\n\n老人需要{{关怀|guānhuái|show care for}}。";
    const index = indexLessonHelp(vocabulary, passage);
    expect(index.get("寻找")?.meaning).toBe("look for");
    expect(index.get("关怀")?.meaning).toBe("show care for");
    expect(index.get("关怀")?.examples).toEqual([{ text: "老人需要关怀。", source: "Lesson passage" }]);
  });

  it("still ignores other sections when a 句型 heading marks a structured file", () => {
    const vocabulary = "## 句型\n\n**毫无 n.** (no ... at all)\n\n## Notes\n\n{{处理|chǔlǐ|handle}}";
    expect(indexLessonHelp(vocabulary, "").get("处理")?.meaning).toBeUndefined();
  });
});
