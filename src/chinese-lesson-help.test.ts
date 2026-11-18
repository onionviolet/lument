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
