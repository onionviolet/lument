import fs from "node:fs";
import path from "node:path";

const DENY = /(IndexedDB|leveldb|browser-profiles|Application Support|\/Library\/|Chrome|Chromium|Anki2|collection\.anki|\.sqlite|learner-data|\.local-data)/i;

function realish(p) {
  // realpath of the deepest existing ancestor, plus the not-yet-existing tail.
  let cur = path.resolve(p);
  const tail = [];
  while (!fs.existsSync(cur)) {
    tail.unshift(path.basename(cur));
    const up = path.dirname(cur);
    if (up === cur) break;
    cur = up;
  }
  return path.join(fs.realpathSync(cur), ...tail);
}

/** Throws unless `out` resolves inside <repoRoot>/work/ and is not a browser/database path. */
export function assertOutAllowed(out, repoRoot) {
  if (!out) throw new Error("--out is required");
  const workReal = realish(path.join(repoRoot, "work"));
  const target = realish(out);
  const rel = path.relative(workReal, target);
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel))
    throw new Error(`Refusing --out ${out}: it must be inside ${path.join(repoRoot, "work")}/`);
  if (DENY.test(rel) || DENY.test(path.resolve(out)))
    throw new Error(`Refusing --out ${out}: path looks like a browser profile or database location`);
  return target;
}
