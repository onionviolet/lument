#!/usr/bin/env node
// Packs a lumen-course-1 folder into one backup the learner restores in Settings.
//
//   node scripts/course/build-course.mjs <folder> [--out file.lumen.zip] [--check]
//
// --check validates and writes nothing. Exit 1 means problems (listed, nothing
// written); exit 2 means the command line was wrong.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const USAGE =
  "Usage: node scripts/course/build-course.mjs <folder> [--out file.lumen.zip] [--check]";
const IMAGES = [
  ["image/png", /^\x89PNG/],
  ["image/jpeg", /^\xff\xd8\xff/],
  ["image/gif", /^GIF8[79]a/],
  ["image/webp", /^RIFF[\s\S]{4}WEBP/],
];

function parseArgs(argv) {
  const args = { check: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--check") args.check = true;
    else if (a === "--out" && argv[i + 1]) args.out = argv[++i];
    else if (!a.startsWith("-") && !args.folder) args.folder = a;
    else return;
  }
  if (!args.folder || (args.out && !/\.zip$/i.test(args.out))) return;
  return args;
}

// Every file a course names must stay inside its folder, links included.
function folderReader(folder, blobs) {
  const root = fs.realpathSync(folder);
  const bytes = (name) => {
    if (typeof name !== "string" || !name)
      throw new Error("Give a file path relative to the course folder.");
    if (path.posix.isAbsolute(name) || path.win32.isAbsolute(name) || /^[a-z]:/i.test(name) || name.includes("\\") || name.split("/").includes(".."))
      throw new Error(`"${name}" must be a relative path inside the course folder, written with / and without "..".`);
    let real;
    try {
      real = fs.realpathSync(path.join(root, name));
    } catch {
      throw new Error("File not found.");
    }
    const inside = path.relative(root, real);
    if (inside === ".." || inside.startsWith(".." + path.sep) || path.isAbsolute(inside))
      throw new Error(`"${name}" is a link that leads outside the course folder.`);
    if (!fs.statSync(real).isFile()) throw new Error("That path is not a file.");
    return fs.readFileSync(real);
  };
  return {
    text: (name) => {
      const data = bytes(name);
      try {
        return new TextDecoder("utf-8", { fatal: true }).decode(data);
      } catch {
        throw new Error("Not UTF-8 text. Save the file as UTF-8.");
      }
    },
    image: (name) => {
      const data = bytes(name);
      const head = data.subarray(0, 16).toString("latin1");
      const type = IMAGES.find(([, magic]) => magic.test(head))?.[0];
      if (!type) throw new Error("Not a PNG, JPEG, GIF or WebP image.");
      const hash = createHash("sha256").update(data).digest("hex");
      blobs.set(hash, { blob: new Blob([data], { type }), type, size: data.length });
      return "lumen-blob:" + hash;
    },
  };
}

async function main(argv) {
  const args = parseArgs(argv);
  if (!args) {
    console.error(USAGE);
    return 2;
  }
  if (!fs.existsSync(path.join(args.folder, "course.json"))) {
    console.error(`No course.json in ${path.resolve(args.folder)}.\n${USAGE}`);
    return 2;
  }
  const { createServer } = await import("vite");
  const vite = await createServer({
    root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."),
    configFile: false,
    logLevel: "silent",
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    appType: "custom",
  });
  let temp;
  try {
    const { buildCourseWorkspace, CourseProblems } = await vite.ssrLoadModule("/src/course-package.ts");
    const { exportBackup, readBackup } = await vite.ssrLoadModule("/src/backup.ts");
    const blobs = new Map();
    const reader = folderReader(args.folder, blobs);
    let built;
    try {
      let manifest;
      try {
        manifest = JSON.parse(reader.text("course.json").replace(/^\uFEFF/, ""));
      } catch (e) {
        throw new CourseProblems([`course.json: ${e.message}`]);
      }
      built = buildCourseWorkspace(manifest, reader);
    } catch (e) {
      if (!(e instanceof CourseProblems)) throw e;
      console.error(`${e.problems.length} problem(s). Nothing was written.`);
      for (const p of e.problems) console.error(`- ${p}`);
      return 1;
    }
    const { workspace, summary } = built;
    const { blob, missing } = await exportBackup(workspace, async (hash) => blobs.get(hash));
    if (missing.length) throw new Error("A question image was not packed.");

    const out = path.resolve(args.out ?? path.join(args.folder, `${summary.id}.lumen.zip`));
    if (args.check) await readBackup(blob);
    else {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      temp = out + ".partial";
      fs.writeFileSync(temp, Buffer.from(await blob.arrayBuffer()));
      await readBackup(new Blob([fs.readFileSync(temp)]));
      fs.renameSync(temp, out);
      // Exit 1 from check-ignore: inside a repository and not ignored. 128: no repository.
      const ignored = spawnSync("git", ["-C", path.dirname(out), "check-ignore", "-q", "--", path.basename(out)]);
      if (ignored.status === 1)
        summary.warnings.push(`${out} is inside a Git repository and not ignored. Course material may be private: do not commit it.`);
    }

    console.log(`${summary.title} (${summary.id})`);
    console.log(`  guide items: ${summary.guideItems}`);
    console.log(`  practisable questions: ${summary.practisable}`);
    console.log(`  drafts (no check): ${summary.drafts}`);
    console.log(`  cards: ${summary.cards}`);
    console.log(`  sources: ${summary.sources}`);
    for (const w of summary.warnings) console.log(`Warning: ${w}`);
    console.log(args.check ? "Check passed. Nothing was written." : `Wrote ${out} (${blob.size} bytes), read back and verified.`);
    return 0;
  } catch (e) {
    console.error(`Could not build the course. ${e.message}`);
    return 1;
  } finally {
    if (temp) fs.rmSync(temp, { force: true });
    await vite.close();
  }
}

process.exitCode = await main(process.argv.slice(2));
