import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { pool } from "./emt";
import { runnable } from "./assessment";
import { exportBackup, readBackup } from "./backup";
import { buildCourseWorkspace, CourseProblems, type CourseReader } from "./course-package";
import { courseResources } from "./course-workspace";
import { demo } from "./demo";
import { guideChoices } from "./desk/drill";
import { merge } from "./storage";

const root = fileURLToPath(new URL("..", import.meta.url));
const example = join(root, "studio/examples/courses/counting-basics");

// The example folder with some files replaced, held in memory.
function folder(edits: Record<string, (value: any) => unknown> = {}): { manifest: unknown; reader: CourseReader } {
  const text = (path: string) => {
    const raw = readFileSync(join(example, path), "utf8");
    return edits[path] ? JSON.stringify(edits[path](JSON.parse(raw))) : raw;
  };
  return {
    manifest: JSON.parse(text("course.json")),
    reader: {
      text,
      image: () => {
        throw new Error("File not found.");
      },
    },
  };
}
const build = (edits?: Parameters<typeof folder>[0]) => {
  const { manifest, reader } = folder(edits);
  return buildCourseWorkspace(manifest, reader);
};
const problemsOf = (edits: Parameters<typeof folder>[0]) => {
  try {
    build(edits);
  } catch (e) {
    expect(e).toBeInstanceOf(CourseProblems);
    return (e as CourseProblems).problems;
  }
  throw new Error("Expected problems.");
};

describe("course package", () => {
  it("builds the example and survives a backup round trip", async () => {
    const { workspace, summary } = build();
    expect(summary).toMatchObject({ guideItems: 6, practisable: 14, drafts: 1, cards: 6, sources: 2 });
    const { blob, missing } = await exportBackup(workspace, async () => undefined);
    expect(missing).toEqual([]);
    const restored = (await readBackup(blob)).workspace;
    expect(restored).toEqual(JSON.parse(JSON.stringify(workspace)));

    const guide = restored.guides![0];
    const linked = guideChoices(restored, guide);
    expect(new Set(linked.map((l) => l.itemId))).toEqual(new Set(["Q1", "Q2", "Q3", "Q4", "Q5", "Q6"]));
    const questions = restored.questionCollections!.flatMap((c) => c.items);
    expect(questions.every((q) => q.meta?.keyOrigin === "agent" && runnable(q))).toBe(true);

    const resources = courseResources(restored, restored.courses[0]);
    expect(resources.sources).toHaveLength(2);
    expect(resources.sets).toHaveLength(1);
    expect(resources.collections).toHaveLength(2);
  });

  it("restores into a new user's demo workspace", async () => {
    const { workspace } = build();
    const { blob } = await exportBackup(workspace, async () => undefined);
    const start = demo();
    const merged = merge(start, (await readBackup(blob)).workspace);
    expect(merged.courses).toHaveLength(start.courses.length + 1);
    expect(merged.courses.find((c) => c.id === "counting-basics")).toBeDefined();
    expect(merged.sources).toHaveLength(start.sources.length + 2);
    expect(merged.sets).toHaveLength(start.sets.length + 1);
    expect(merged.guides).toHaveLength(1);
    expect(merged.questionCollections!.flatMap((c) => c.items)).toHaveLength(14);
    expect(merged.questionDrafts).toHaveLength(1);
  });

  it("keeps an unchecked question out of practice", () => {
    const { workspace } = build();
    const draft = JSON.parse(workspace.questionDrafts![0].body).items[0];
    expect(draft.id).toBe("counting-basics:bench");
    expect(draft.meta).toMatchObject({ status: "draft", keyOrigin: "agent" });
    expect(runnable(draft)).toBe(false);
    expect(pool(workspace).some((p) => p.q.id === draft.id)).toBe(false);
  });

  it("refuses a second restore of the same course", () => {
    const first = merge(demo(), build().workspace);
    expect(() => merge(first, build().workspace)).toThrow("Assessment IDs overlap existing work. Nothing was replaced.");
  });

  it("reports every problem at once", () => {
    const problems = problemsOf({
      "course.json": (c) => ({ ...c, verified: true }),
      "questions/arranging.json": (f) => {
        f.items[0].source.excerpt = "Not in the notes.";
        f.items[1].guideItem = "Q99";
        f.items[2].status = "verified";
        f.items[2].check.learner = true;
        f.items[3].key = ["zz"];
        f.items[4].meta = { keyOrigin: "learner" };
        return f;
      },
      "questions/choosing.json": (f) => {
        f.items[0].id = "lunch";
        return f;
      },
    });
    const report = problems.join("\n");
    for (const part of [
      'course.json: unknown field "verified"',
      "questions/arranging.json: lunch: source.excerpt is not verbatim",
      'add-or-multiply: guideItem "Q99" is not an item',
      'queue: unknown field "status"',
      'queue: check: unknown field "learner"',
      "flags: Choose a valid key",
      'medals: unknown field "meta"',
      "questions/choosing.json: lunch: question id is already used in questions/arranging.json",
    ])
      expect(report).toContain(part);
  });

  it("refuses questions about collected work", () => {
    const problems = problemsOf({
      "guide.sheet.json": (g) => {
        const { steps, teach, check, ...item } = g.questions[0];
        g.questions[0] = { ...item, steps: [], teach: "", collected: true };
        return g;
      },
    });
    expect(problems.some((p) => p.includes('guideItem "Q1" is collected work'))).toBe(true);
  });
});

describe("build-course command", () => {
  const temp = mkdtempSync(join(tmpdir(), "lumen-course-"));
  afterAll(() => rmSync(temp, { recursive: true, force: true }));

  it("refuses paths that leave the folder and writes nothing", () => {
    const course = join(temp, "course");
    cpSync(example, course, { recursive: true });
    const outside = join(temp, "outside");
    mkdirSync(outside);
    writeFileSync(join(outside, "secret.md"), "Private text.\n");
    symlinkSync(outside, join(course, "linked"), "junction");
    const manifest = JSON.parse(readFileSync(join(course, "course.json"), "utf8"));
    manifest.sources.push(
      { id: "up", file: "../outside/secret.md", title: "Up" },
      { id: "absolute", file: join(outside, "secret.md").replaceAll("\\", "/"), title: "Absolute" },
      { id: "link", file: "linked/secret.md", title: "Link" },
    );
    writeFileSync(join(course, "course.json"), JSON.stringify(manifest));
    const run = spawnSync(process.execPath, [join(root, "scripts/course/build-course.mjs"), course], { encoding: "utf8" });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('"../outside/secret.md" must be a relative path');
    expect(run.stderr).toContain("must be a relative path inside the course folder");
    expect(run.stderr).toContain('"linked/secret.md" is a link that leads outside');
    expect(existsSync(join(course, "counting-basics.lumen.zip"))).toBe(false);
  }, 60000);
});
