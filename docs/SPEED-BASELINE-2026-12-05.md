# Speed baseline (December 5, 2026)

Measurement only. Nothing was optimised. Production build served by `vite preview`, headless Chrome on this Mac, synthetic data only:
- the EMT proof bank (153 questions);
- the same bank multiplied 100 times (15,300 questions, 13 MB backup) by `scripts/verify/scale-fixture.ts`.

Numbers are medians of 3 unless noted.

**Headline:** the app is already fast at 15,300 questions. Every screen switch costs 10 to 40 ms of script, layout and style. The two slow things are the 300 ms launch wait on lazy pages and the PR gate.

## The three slowest things

| # | What | Measured | Cause | Expected gain |
|---|---|---|---|---|
| S1 | **PR gate** (`npx vitest run` + `npm run proof`) | **about 128 s**: vitest 4 to 6 s, proof 124 s | The proof is three serial steps. `tsc -b` (8 s) and `vite build` (6 s) run first. `emt-quiz-proof` (about 50 to 63 s) follows: 58 checks in about 20 fresh contexts, each restoring a backup, one after another. `a11y-proof` (about 55 to 64 s) runs last: 45 axe scans across layouts and pages, one after another. Fixed waits add only about 4 s. | Running the two browser suites side by side, and splitting `a11y-proof` across 3 or 4 contexts, should bring the proof to about 45 to 60 s, so the gate drops to about 55 to 65 s (2x). This is inference from the per-step times. Vitest is already fast. |
| S2 | **Launch onto any page other than Today or Practice** (Progress, Library, Settings, after a reload or reopen) | **about 340 to 400 ms** to the page heading, against 26 to 50 ms for Today on an empty workspace and 107 to 143 ms with 15,300 questions | Each page is a lazy chunk (`src/pages.tsx`). On launch it suspends once, so React shows "Loading…". React 19 then holds the reveal for at least 300 ms (`FALLBACK_THROTTLE_MS = 300` in react-dom 19.3). The chunks themselves arrive within 40 ms. `pages.tsx` already avoids this for in-app navigation, but not for the first render after launch. | Preloading the launch page's chunk before the first render (`preloadPage` on the hash route) or starting with it loaded should remove most of the 300 ms, giving about 50 to 100 ms (3 to 7x on those pages). Inference, not tried. |
| S3 | **Heaviest screen: Practice › Questions** with 15,300 questions | **37 ms** of script, layout and style on first open, 1 ms after | Builds the question hub summaries over every collection on first visit. | Little to gain at this size. It grows with the bank. Re-measure at 50,000 or more before acting. |

### Start numbers in full

ms from navigation to the page heading after a reload (`scripts/verify/start-timing.mjs`):

| Landing page | Empty workspace | 15,300 questions |
|---|---|---|
| Today | 50, 26, 27 | 130, 122, 143 |
| Practice | 38, 41, 37 | 118, 107, 109 |
| Progress | 349, 338, 354 | 404, 392, 392 |
| Library | 337, 340, 357 | 372, 362, 376 |
| Settings & backup | 378, 353, 356 | 388, 377, 377 |

### Other numbers

- **Loading the workspace from IndexedDB:** one read-only transaction over five stores, 42 to 49 ms for 15,300 questions.
- **Restore from backup:** 67 ms for 153 questions and 281 ms for 15,300, from the click to the "Backup imported" notice.
- **Opening bundle:**
  - The first page loads 641 KB of JS and 357 KB of CSS (205 KB and 71 KB gzipped).
  - Any page other than Today also loads the 724 KB `ui` chunk (270 KB gzipped).
  - CSS is a single 357 KB file, large for an app this size, but it isn't on the critical path in these numbers.
- **Screen switches in the running app** (Practice, Library, Progress, Today, Search) all cost 1 to 37 ms of CPU at 15,300 questions.

## What is not measured

- **The installed desktop app** (Tauri WKWebView) was not measured. Chrome numbers are a proxy.
- **Card-heavy workspaces.** The scale fixture multiplies questions only, because the EMT bank has no card sets or attempts. A large card library with long review history is untested.
- **The earlier storage baseline** (`docs/SCHEMA-V2-DESIGN.md` G1: a theme toggle commit takes 300 ms on media tier L against 70 ms on S) is older evidence and was not re-run.
- **"1000x faster"** isn't reachable at runtime: most screens already render within one or two frames. The gate is where the minutes go.

## Reproduce

```bash
npm run build
```

```bash
npx vite preview --host 127.0.0.1 --port 5242 --strictPort
```

```bash
LUMEN_URL=http://127.0.0.1:5242/ node scripts/verify/start-timing.mjs work/emt-x100.lumen.zip
```

Build the scale fixture with the command in the header of `scripts/verify/scale-fixture.ts`.

## Search (SR1), December 6, 2026

**Result: no code change.** Typing in workspace search is not slow enough at 15,300 questions to justify memoising `searchWorkspace`.

Method: production build, `vite preview` on port 5250, headless Chrome, the 15,300-question fixture restored through Settings & backup. A temporary in-page counter and timer wrapped `searchWorkspace` (removed afterwards). Keystroke-to-paint is measured in page: `keydown` timestamp to a task queued after the next `requestAnimationFrame`. Queries typed into "Search your workspace": "patient" (7 keys), "airway management" (17 keys), "zzzz" (4 keys, no matches), at 150 ms and 20 ms per key, 3 runs each.

Before (current code):

| Measure | Result |
|---|---|
| `searchWorkspace` runs per keystroke | exactly 1 (7/7, 17/17, 4/4 in every run), also at 20 ms per key |
| Cost of one run | 5 to 13 ms (a run-to-run spread on the same build; most runs 11 to 13 ms at 150 ms per key, 5 to 8 ms at 20 ms per key) |
| Keystroke to paint, median | 6.7 to 18.7 ms across runs (the same build swung this much between runs; it sits at one frame) |
| Keystroke to paint, first key | 26 to 30 ms in every run |

The first-key cost is mounting the results view, not the scan: it is identical when the scan is memoised.

Tried and reverted: `useMemo` on `[w, query]` plus `useDeferredValue(query)` inside `SearchResults`, with `App` passing only a boolean. Runs per keystroke stayed at 1 (each keystroke at 20 ms spacing still got its own deferred render), medians stayed inside the same 7 to 18 ms noise band, and the first key stayed at 26 ms. No measurable gain, so it was not kept.

Why it is not worth fixing now: one run per keystroke, and the scan (5 to 13 ms) fits inside one frame at this size. It grows linearly with the bank, so re-measure at 50,000 questions or more (about 40 ms per key by extrapolation). Then the fix to try is the same memo plus a debounced query, since `useDeferredValue` alone did not reduce the number of scans.

## Card-heavy workspaces (SP1), December 6, 2026

Measurement only. No `src/` file was changed. Production build (`npm run build`) served by `vite preview` on port 5251, headless Chrome on this Mac, synthetic data only. Medians of 3 runs. Fixtures from `scripts/verify/scale-cards-fixture.ts`, runner `scripts/verify/cards-speed.mjs`.

### Method

- **Fixture, per tier (5,000 and 50,000 cards):** 4 courses, 20 sets (5 per course), one review per card, 3 to 6 checked card attempts per card on distinct days of the last 120 days (22,508 and 224,846 attempts), grouped into one saved session per set and day (2,400 sessions in both tiers). Reviews are due now or overdue for 12%, inside 7 days for 25%, and 8 to 60 days out for the rest; 3% of cards are leech-like. Questions: 1,000 and 10,000 (EMT single-choice items as templates), 8 collections filed under the courses, 60% tried, 1 to 3 attempts each, saved in practice runs. 5 exam profiles dated 3, 7, 14, 30 and 45 days ahead (four tied to a course). 10 study guides (the number theory example under new ids) with about 32 checked attempts each. Backups: 11 MB and 102 MB.
- **Dates are relative to when the fixture is built.** Rebuild it the same day you measure. Attempts dated today are set to 9 to 21 h, so some sit later than "now" at night; that only trims retention rows slightly.
- **Timing:** each run restores the backup into a fresh context, reloads, then samples every animation frame in the page (`requestAnimationFrame`) and records long tasks (over 50 ms) with a `PerformanceObserver`. "Today first paint" is ms from navigation to the first frame with the Today heading. The "Before your exams" planner and the retry rows are in that same frame, so they cost nothing extra to show. "Open Progress" is ms from the in-page click on the sidebar button to the frame that shows the last Progress section ("Saved card sessions"). "Launch on Progress" is a reload with Progress as the landing page.
- **Long tasks:** the count, total and largest are for the whole 3 to 5 s window after the action. Counting only tasks that start before the "ready" frame changes the figures for Progress, because a large task can land just after that frame; the whole-window figures are the stable ones.
- **Top functions:** a CDP CPU profile (200 us sampling) of one run per page on a build with source maps (same minified code, so same timing class), resolved to source. One run, so read it as ranking, not as a timing.
- **Not covered:** the installed Tauri app; question counts above 10,000 (the planner and due-question code scales with questions, not cards, and stayed out of the top functions here); cold-cache loads.

### Results

| Page | Metric | 5,000 cards | 50,000 cards |
|---|---|---|---|
| Today, launch | first paint (ms) | 174 | 1,195 |
| | long tasks (count, total ms, largest ms) | 0 | 3, 446, 193 |
| Progress, open from Today | ready (ms) | 302 | 1,401 |
| | long tasks (count, total ms, largest ms) | 3, 408, 178 | 3, 2,445, 1,229 |
| Progress, launch page | ready (ms) | 777 | 3,103 |
| | long tasks (count, total ms, largest ms) | 3, 402, 177 | 6, 2,937, 1,242 |

Runs, in order, for the figures that moved most: Progress open at 50,000 was 1,368, 1,458 and 1,401 ms ready, with 2,445, 1,284 and 2,623 ms of long tasks in the window. Progress launch at 50,000 was 4,352, 3,103 and 3,086 ms. For comparison the 15,300-question baseline above has Today at about 130 ms and Progress as a launch page at about 390 ms.

### Top self-time functions (one profile each)

| Page and tier | Top three |
|---|---|
| Progress open, 5,000 | the `ActivityPage` render, 202 ms; `date()` in `src/ui-core.tsx:218`, 76 ms; garbage collection, 16 ms |
| Progress open, 50,000 | the `ActivityPage` render, 2,014 ms; `retentionTable` at `src/retention.ts:14`, 93 ms (`spacedReviews`, 92 ms, is the next frame); `activeReviewRows` (`src/engine.ts:82`), 82 ms. Then `date()` 76 ms, `todayOf` 36 ms, `dueForecast` 22 ms |
| Today launch, 50,000 | IndexedDB load callback (`src/db.ts:105`), 211 ms; `activeReviewRows`, 84 ms; garbage collection, 70 ms. Then `engine.ts:86` 64 ms and `today.ts:72` 56 ms |
| Today open in app, 50,000 | `activeReviewRows`, 129 ms; the per-set due count in `today.ts:68`, 53 ms; `demand` (`assessment.ts:657`), 19 ms |
| Today launch, 5,000 | IndexedDB load callback, 20 ms; `activeReviewRows`, 7 ms; `today.ts:72`, 5 ms |

What the planner does: `planSessions`, `scheduledQuestions`, `guideRows` and the retry rows never reach the top eight on any page or tier. Today's cost at 50,000 cards is workspace load plus the card due count, not the exam planner.

Where the 2 s in the `ActivityPage` render comes from (inference, one check): the "last seven days" bars call `localDay()` (`toLocaleDateString`) twice for every checked attempt, once per day, so 7 x 224,846 x 2 calls. The same loop in isolation in Chrome (224,846 timestamps, 7 days) took 1,114 ms. The rest is rendering all 2,400 "Saved card sessions" buttons plus the `date()` calls (2,400 calls with an options object took 38 ms alone, but the profile charges 76 ms to them).

### Which costs look worth fixing (proposals for the owner, nothing applied)

- **P1, Progress seven-day bars (clear win at scale).** Bucket the attempts once by local day (one pass, one `Date` per attempt, or integer day arithmetic) and look up the 7 days. Expected: most of the 1.1 s at 50,000 cards goes away; at 5,000 about 100 ms. Same pattern as the stats pass in `src/stats.ts`, which already computes the local day once.
- **P2, "Saved card sessions" renders every session.** 2,400 buttons in both tiers, and the same list that PR1 in refill C already flags. A cap with "Show all" removes the rest of the render cost and a lot of DOM. Cost at 5,000 cards is small, so the case rests on long-history users.
- **P3, `activeReviewRows` runs twice per workspace change** (once in `workspaceStats`, once in `todayOf`), each time building a key set over all cards and filtering all reviews: 82 to 129 ms at 50,000 cards. Computing it once per workspace change (memoised on `w.sets` and `w.reviews`) would remove one of the two. Worth it only if 50,000 cards is a target; at 5,000 it is 7 ms.
- **P4, Today at 50,000 cards takes 1.2 s to first paint**, of which about 210 ms is the IndexedDB load callback and about 80 ms garbage collection. Not a fix target alone; revisit with the launch-page work in S2 above, which would apply here too (Progress as a launch page is 3.1 s).
- **Leave alone:** the planner, due questions, retention table, forecast and leech list (each under about 100 ms at 50,000 cards, and nothing on Today scales with attempts).

Reproduce (fixture first, then a production build served on 5251):

```bash
npx esbuild scripts/verify/scale-cards-fixture.ts --bundle --platform=node --format=esm --outfile=work/scale-cards.mjs
node work/scale-cards.mjs 5000 <path to emt-synthetic.lumen.zip> work
node --max-old-space-size=8192 work/scale-cards.mjs 50000 <path to emt-synthetic.lumen.zip> work
npm run build && npx vite preview --host 127.0.0.1 --port 5251 --strictPort
LUMEN_URL=http://127.0.0.1:5251/ node scripts/verify/cards-speed.mjs work/cards-5000.lumen.zip
```

Add `--profile` and serve a `vite build --sourcemap --outDir work/dist-map` build (`vite preview --outDir work/dist-map`) for the function ranking.
