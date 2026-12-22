# Course desk

Open `#desk` to read a course guide and drill its linked questions in place, in any format. To open a particular item, use a link such as `#desk&course=c-num&spot=Q2`. The desk remembers the last course, guide and item on this device.

For a course without a guide, the shelf lists its reviewed question types. Open a type to compare worked variations where available and read the course prompts. Drill this type starts up to three matching questions. Finish or Escape returns to the same part of the reading column. A type link uses the format ID, for example `#desk&course=emt&spot=options-table`.

The guide panel uses questions pinned to the current guide revision. "Ways this is asked" lists the current item's own questions. Up to five from the neighbouring items stay under Nearby and drill separately. Worked answers on the page are hidden during a drill, without moving it. An item's dot and label read both its drills and its check on the page. Each Check records a practice attempt in the normal quiz history. Answers opened in the preview count as revealed for that drill. Guide checks and self-marks use the embedded course guide's own history. Finish and Escape return focus and scroll position to the reading item.

## Synthetic walk

From the repository root, run:

```sh
STAGE3_PROOF_OUT=work/stage3-proof npx vitest run src/stage3-proof-fixture.test.ts
npm run build
node src/desk/walk/desk-walk.mjs
```

The walk starts a production preview on port 5262. At each viewport it restores the synthetic backup through Settings & backup in a fresh Chrome context, scrolls to Q2, counts every click until the drill opens, checks the return position within 4 px and verifies the changed shelf dot after reload. It prints the measurements and writes four captures per viewport to `work/n3-captures/`.

`walk/inc-walk.mjs` is the historical comparison from prototype commit `fe125ce`. It targets the incumbent shell from that comparison on port 5261.

For the wide-format walk, run `npm run build` and then `node src/desk/walk/desk-wide-walk.mjs`.
It generates its own SYNTHETIC strip course, restores it in fresh Chrome contexts on port 5263
and measures the reader and panel through category sorting, an options table and an image hotspot.
Each question is followed by a narrow choice in the same practice run. At both viewport sizes
the walk checks a direct return and a return via the narrow question, then reloads to verify the
item's saved results. Captures and the fixture go to `work/n4-captures/`.

For the new-user course walk, run `npm run build` and then `node src/desk/walk/desk-course-walk.mjs`.
It packs `studio/examples/courses/counting-basics`, restores it beside the sample courses on port 5266
and drills a typed and a multiple-choice question. Captures go to `work/course-captures/`.

For the question-type walk, generate the standard EMT backup, build, then run:

```sh
EMT_PROOF_OUT=work/emt-proof npx vitest run src/emt-proof-fixture.test.ts
npm run build
node src/desk/walk/desk-emt-walk.mjs
```

The walk files the fixture's five domain collections into a synthetic course through the library, then opens its desk on port 5265. It checks an options-table drill, the reading position on Finish and the number tried after reload. Both viewports write reading, drill and returned captures to `work/x2-captures/`.
