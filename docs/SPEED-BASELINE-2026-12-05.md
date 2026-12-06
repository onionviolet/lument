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
