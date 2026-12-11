# Course desk

Open `#desk` to read a course guide and drill its linked multiple-choice questions in place. To open a particular item, use a link such as `#desk&course=c-num&spot=Q2`. The desk remembers the last course, guide and item on this device.

The panel uses questions pinned to the current guide revision. It offers the current item first, then its neighbours, up to five questions. Each Check records a practice attempt in the normal quiz history. Answers opened in the preview count as revealed for that drill. Guide checks and self-marks use the embedded course guide's own history. Finish and Escape return focus and scroll position to the reading item.

## Synthetic walk

From the repository root, run:

```sh
STAGE3_PROOF_OUT=work/stage3-proof npx vitest run src/stage3-proof-fixture.test.ts
npm run build
node src/desk/walk/desk-walk.mjs
```

The walk starts a production preview on port 5262. At each viewport it restores the synthetic backup through Settings & backup in a fresh Chrome context, scrolls to Q2, counts every click until the drill opens, checks the return position within 4 px and verifies the changed shelf dot after reload. It prints the measurements and writes four captures per viewport to `work/n3-captures/`.

`walk/inc-walk.mjs` is the historical comparison from prototype commit `fe125ce`. It targets the incumbent shell from that comparison on port 5261.
