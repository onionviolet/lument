# Recognition drill

*Type: CURRENT-STATE. Audience: deck authors, agents preparing decks, and anyone changing the drill. Built on branch `claude/recognition-drill`, December 6, 2026.*

A recognition drill trains the step before solving: reading a question and naming its type and method. The learner sees a stem, picks a method from the methods in that unit, then sees the cue that should have tipped them off, the method's steps and the worked answer. Misses come back sooner.

## Deck format

A deck is a JSON study file with `"schema": "lumen-recognition-drill-1"`. Name it `*.drill.json` so folder browsing finds it. [The synthetic sample](../studio/examples/recognition-sample.drill.json) shows every field.

```text
deck      schema, id, title, subject?, source? { label, note? }, units[1..50]
unit      id, title, types[2..30]          (a unit needs two types, or there is nothing to recognize)
type      id, name, cues[1..12], method, steps[1..20], examples[1..50], generator?
example   id, stem, answer                 (stem and answer are Markdown, with math)
generator { kind, ...settings }            (a named built-in; decks never carry code)
```

IDs use letters, digits, `-` and `_`, up to 64 characters. Type IDs are unique across the whole deck, because answers are recorded per type and survive later revisions. Unknown fields are refused so a typo does not vanish silently. `validateRecognitionDeck` in `src/recognition-drill.ts` lists every problem in reading order.

### Generators

| Kind | Settings (defaults) | Fresh stem |
|---|---|---|
| `isbn10-check` | none | first nine ISBN-10 digits, find the check digit (X for 10) |
| `isbn13-check` | none | first twelve digits starting 978 |
| `upc-check` | none | first eleven UPC-A digits |
| `luhn-check` | `digits` 6 to 18 (11) | the payload before a Luhn check digit |
| `mod-inverse` | `maxModulus` 7 to 500 (60) | solve ax ≡ 1 (mod m) |
| `gcd` | `max` 20 to 10000 (500) | gcd of two numbers with a shared factor |
| `binomial` | `maxN` 5 to 30 (15) | committee of k from n |
| `stars-bars` | `maxTotal` 4 to 40 (20), `maxParts` 2 to 8 (5), `atLeastOne` (false) | x₁ + … + xₖ = n |
| `arithmetic-term` | none | four terms, find term n |
| `geometric-term` | none | four terms, find term n |

Each generated stem comes with its worked steps. A seed rebuilds the same stem, and each answer records the generator and seed. Unit tests check every generator over 400 seeds against an independent computation (full-number checksum validation, brute-force gcd and stars-and-bars counts, Pascal's triangle, term-by-term sequence extension).

"Fresh numbers where available" is off by default. With it on, a type that has a generator gets a generated stem; other types keep using their authored examples.

## Scheduling

Answers are stored raw in `drillAttempts` (file, revision, type, chosen type, time, and the example ID or generator seed). Standing is derived on every read and nothing else is written. No card reviews, evidence or mastery records change. An answer is learning history, so it clears Undo rather than being undoable.

- Per type, across a sitting: a missed type comes back after two other stems. The type just shown is not repeated when another is available.
- Across days, the same documented shape as card review: a miss is due in 10 minutes; correct answers wait 1 day, then 3, then double to 180 days; a correct answer before the type is due counts but does not grow the interval.
- Among due types (never tried, missed or past their interval), a type is drawn with weight 1 + 2 × misses, so missed types come up more often. When nothing is due, the draw covers every type in scope.
- Authored examples rotate, least recently used first.

The table under "Standing by question type" shows tries, misses, the method most often picked instead, and when each type is next due. These are practical rules, not a calibrated memory model. A different scheduler (for example FSRS) is an open owner decision and would replace only `standings` and `nextType`.

## Where it lives

- **Import:** Library › Sources & notes › Open a study file (or Browse a study folder). The preview shows units and type counts. Save it standalone or into a course.
- **Agents:** `queue_study_file` accepts a `.drill.json` deck through the same pending-proposal and receipt route as sheets and lessons. A desktop build older than this branch will refuse a deck as an invalid study sheet.
- **Drill:** open the saved study file. Choose a unit or all units, then Start. Keys 1 to 9 choose a method; Enter moves to the next stem.
- **Backups:** a workspace with a drill deck or any drill answer exports backup envelope 12. Older readers refuse it rather than drop the drill. Workspaces without drills keep their older envelope.

Placement inside a study file is a starting point. A course tab, a Today row for due types, or a Practice door are open choices for the owner.

## Real decks stay local

This repository is public. Commit only synthetic decks. Keep a real course deck outside Git, for example in `.local/drills/` inside a checkout (ignored) or in the course's linked lesson folder, and bring it in through the file picker or `queue_study_file`. Learner answers live only in the app's IndexedDB and its backups.

## Checks

- `src/recognition-drill.test.ts`: validation, generator fuzzing, scheduling, attempt records, study file intake, the MCP request path, envelope 12 round trip and refusal under 11, and static render.
- `node scripts/verify/recognition-drill-proof.mjs` (after `npm run build`, port 5271, isolated headless Chrome, synthetic sample only): file-picker import, keyboard answers, an answer clearing Undo, Enter on a disclosure row not advancing, the missed type's return after two stems, a generated stem with its seed and worked steps, and answers persisting after reload. Evidence goes to Git-ignored `work/recognition-drill-proof-*`.
- Not checked: the installed desktop app, the live MCP transport into a native build, screen readers and phone layout.
