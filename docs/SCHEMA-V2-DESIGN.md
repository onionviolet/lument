# Schema v2 design

Proposal, 2026-10-16; V1-V3 approved and implemented 2026-10-17 (results in [A2 storage baseline](A2-STORAGE-BASELINE.md#after-schema-v2-2026-10-17)). V4 (course graph) and V5 (Anki bridge) are not started. The real-data origin has not been migrated. Evidence: [A2 storage baseline](A2-STORAGE-BASELINE.md) (B1-B3), [vision gap map](VISION-GAP-2026-10-16.md) (F1-F3).

**Current planning revision, 2026-10-20:** [ROADMAP.md](../ROADMAP.md) owns M1-M5 sequencing. The planned contracts below integrate V4/V5 with reusable representations and the artifact workbench. The broader graph/workbench implementation remains on hold; the later authorized T1-T5 extension is documented below and required no learner-schema change. The original storage proposal and as-built differences are retained for provenance; an unimplemented upgrade screen or rollback button is not a current requirement. Incompatible content requires an explicit reader/writer compatibility gate, not an assumed additive extension.

## Decisions already made

- **D1 Ownership split (your answer, 2026-10-16):** Anki owns long-term scheduling of cards. Lumen owns multiple-choice questions and everything else (sources, notes, courses, activities, assessments, quick practice).
- **D2, revised after V1-V3:** The original proposal combined storage/media/backups and the course graph in one migration. Per-record storage now permits a bounded rewrite of course records and new content contracts without rewriting unrelated media. This does not remove reader/writer compatibility checks. See [as built](#as-built-v1-v3).
- **D3** v1 content is preserved; migration adds only the old-writer guard to that database. Returning to the old copy does not bring later v2 edits with it. Preserve a current-format backup and the original copy; do not promise that an old reader can load new content.

## Original storage goals and checks

These describe the pre-V1-V3 baseline, not current measurements. See [results](A2-STORAGE-BASELINE.md#after-schema-v2-2026-10-17) and [as built](#as-built-v1-v3) before using the historical proposal as an execution checklist.

| ID | Goal | Done check |
| --- | --- | --- |
| G1 | A small edit writes only what changed | Theme toggle commit time on media L is within 2x of media S (today 300 vs 70 ms) |
| G2 | Media stays out of the JS heap until shown | Heap after load on media L under 80 MB (today 256 MB) |
| G3 | Every backup Lumen exports, Lumen can restore | media L and a 1 GB synthetic tier restore into a fresh profile |
| G4 | v1 users upgrade without loss | Migration of `text` and `media:M` fixtures matches field-for-field; v1 backups still import |
| G5 | No silent second authority | An old-build tab cannot write after the upgrade |

## Storage layout

New database `lumen-learning-v2`. The v1 database `lumen-learning` stays untouched apart from one guard (see Migration).

| Store | Key | Holds | Write pattern |
| --- | --- | --- | --- |
| `meta` | name | schema version, generation, migration record, preferences, AI config | small, per change |
| `blobs` | SHA-256 hex | `{ blob: Blob, type, size }` for source originals and images | write once, content-addressed |
| `objects` | `kind:id` | one record per set (with its cards), folder, source (metadata, revision text, extraction; originals as blob refs), note, course, question collection, draft, artifact | per changed object |
| `history` | `kind:id` | one record per session, assessment run, question attempt, mark, course evidence | append; a session record updates only while active |
| `reviews` | `cardId:revision` | Lumen review state for cards not linked to Anki, and for MC items | per changed key |

**Diff save.** State updates are already immutable, so `save(prev, next)` compares each array by object identity and writes only records whose reference changed, plus deletions, in one transaction that also bumps `meta.generation`. The in-memory `Workspace` type stays almost the same, so pages need few changes. The generation check that protects against concurrent tabs carries over unchanged.

**Media refs.** `termImage`, `definitionImage` and `SourceRevision.original` change from data URLs to `lumen-blob:<sha256>`. A `useBlobUrl(ref)` hook reads the blob and returns an object URL, revoking it on unmount. Pasted sources keep their exact original string inline, as now. Session question snapshots copy the ref, not the bytes. Today a snapshot shares the card object in memory and in IndexedDB, but the JSON backup writes the image again for every session that showed it, so real backups grow faster than the fixtures did.

**Blob lifecycle.** Blobs are never deleted while referenced. An explicit "Reclaim unused media" action in Settings lists orphaned blobs (no object, history or draft refers to them) with sizes before deleting. No automatic garbage collection.

## Original migration v1 to v2 proposal

Historical design; the [as-built section](#as-built-v1-v3) records which behavior actually shipped. The course conversion below is still planned.

1. On load, if `lumen-learning-v2` is absent and `lumen-learning` has data, show a one-time screen: what changes, that v1 stays intact, and a button to download the v1 data first (offered, not required).
2. Read the v1 workspace, decode each data URL to a Blob, hash it, and write all v2 stores in one transaction. Record `{ from: 1, v1Generation, at, counts }` in `meta`.
3. Verify by reloading from v2 and comparing counts and hashes with the v1 object. On any mismatch, delete the partial v2 database and keep running on v1 with the error shown.
4. Guard v1: set its `generation` key to a sentinel and add `movedTo: "lumen-learning-v2"`. An old-build tab's next save then fails its generation check and shows "Another tab changed this workspace" instead of writing (G5).
5. Rollback: an older build reads the untouched v1 data after the sentinel is removed. A Settings action "Return to the previous version's data" does that, and it states that changes made since the upgrade stay only in v2 and in v2 backups.

Course graph migration (F1, planned V4). Each legacy course gets one unit, "Objectives". Each objective retains its ID and gets references to its source, set and migrated activity. `introduced` and `studied` carry over as reported states, not mastery. Activity evidence keeps its course/objective IDs and exact old context. Create explicit legacy content revisions rather than infer new prerequisites or map historical attempts to a changed meaning. The broader planned contract is below.

```ts
Course { id, title, subject, description, units: Unit[], examEvidence: Cited[] }
Unit { id, title, objectiveIds: string[], lessonIds: string[] }
Objective { id, title, prerequisites: string[], treatments: Treatment[], introduced, studied }
Treatment = { kind: "reading", sourceId, revision?, page? } | { kind: "set", setId }
          | { kind: "activity", activityId, revision } | { kind: "questions", collectionId }
          | { kind: "artifact", artifactId, revision }
Cited { sourceId, revision, excerpt, note }   // instructor pacing and emphasis only with a cited source
```

The snippet is conceptual, not an implemented TypeScript schema. Store reusable activities by identity when introducing the new contract; do not retain separate inline copies per treatment. The physical IndexedDB layout and registrations must be updated and verified during implementation. Lessons with stable steps and run state enter M2 after M1's reference contracts; advanced authoring remains later.

## Planned course, artifact and evidence contracts

Accepted planning direction, 2026-10-20; no corresponding source/schema change has been made. These logical records extend current owners. They do not require a graph database, a second library or a full agent framework.

| Record | Planned identity/content | Write owner and consumers |
| --- | --- | --- |
| Course/unit/objective | Stable IDs and explicit content revisions; units order objective/lesson references; objectives reference prerequisites and several typed treatments. Instructor dates/emphasis require cited source revisions. | Course editor owns structure. Validate missing targets, duplicate membership and prerequisite cycles. A source mention is not an inferred prerequisite. |
| Lesson | Versioned stable step IDs, objective references, reading/example/artifact references and checkpoint activity/question references. | Authoring owns content/order. Content revision and step identity let runs resume or show an explicit changed-lesson choice. |
| Source citation/selection anchor | Source/revision, page or segment when available, exact quote/context and offsets tied to an explicit extraction/normalization version. | Source/authoring flow owns accepted bindings; a reverse-reference query derives affected content. Relocation to a new revision is reviewable, with moved/ambiguous/missing states; the original anchor remains historical context. |
| Absorbed question and derived content provenance | Source/revision/page or anchor plus original item number/labels, extraction corrections and separately cited key/instructor feedback. Derived questions/cards/artifacts link to the parent item revision and transformation type. | Extend existing source/collection-draft/item/card/artifact owners under the compatibility gate. Uncertain transcription or missing/conflicting keys remain drafts; current accepted collections require valid keys. Preserve original wording/order and supported media context without inventing extracted content. |
| Learning artifact | Extend the current artifact identity with a typed, versioned payload, immutable content revisions, manual/generated origin and existing provenance/review lifecycle. Legacy text artifacts keep their IDs, originals, context and target links. | Workbench owns authored content. Course treatments, search, direct opens and exports reference it. Manual content need not fabricate a provider identity. |
| Representation payload | Primitive/spec version, model/data, views/labels, editable parameters, supported renderer/version, media refs and accessibility fallback. | Trusted renderer consumes validated data. Related views may share a model, but do not force distinct interpretations or source claims to agree. |
| Lesson/activity/artifact run | Instance ID, context (standalone or lesson step), pinned artifact/activity/lesson revisions, control state, scratch/response, random seed/parameters and hint/reveal state. | Learner interaction owns mutable resume state. Reusing an artifact in another lesson creates a distinct run, not another authored artifact. Completed evidence is preserved separately. |
| Supported activity family/instance | A randomized activity may reference a reviewed family/generator revision. An instance freezes its seed, resolved parameters, presented problem and trusted grading context; generator/runtime versions remain explicit. | Extend the existing activity/run owners when the pilot needs families; no separate engine/store is implied. A seed alone is insufficient recovery. Author test cases are construction data, not learner submissions or marks. |
| Attempt/settled mark | Existing raw response and grading/review contracts plus objective/content/runtime revision links and assistance/disclosure context where needed. | Deterministic engine or explicitly labeled human settlement. Generated output, accepted edits, clicks, sliders and reading cannot create a correct attempt. |
| Derived evidence view | Objective revision, contributing records, modality/assistance, pending or outdated evidence, due reason and external observation freshness. | Rebuildable query/cache; never replace the original attempt streams or import a single opaque mastery score. |
| Construction job | Input reference/hash, base revision, action/stage, adapter/runtime identity, events, cancellation/recovery state, draft outputs, acceptance-pack revision/case results and acceptance receipt. | Optional job adapter. Stable case IDs permit valid reuse; changed inputs/specs invalidate old checks. Credentials, raw harness checkpoints and inferred private reasoning are not portable learning records. |

Artifact acceptance makes content available; course attachment links that content; a learner run records interaction; checkpoint grading records evidence. These are four separate transitions. An agent-generated checkpoint must use an implemented activity contract, and generated sample answers must never become learner submissions.

**Revision rules.** Accepted content revisions are immutable. Editing produces a new revision with a diff and invalidates review of the changed draft. Historical runs keep their exact source/content/renderer context. Existing runs can continue on their pinned revision; moving to a changed lesson must explicitly map surviving steps or offer a new run, not guess a position. A material objective change creates a new objective revision and marks previous evidence as historical; titles alone do not justify resetting scores. A source update flags affected content without silently rewriting it.

**Returned-exam absorption and derivation.** [Roadmap IQ1-IQ5](archive/2026-12/ROADMAP_2026-12-11.md#returned-exams-and-question-absorption) reuse collection drafts and validated choice items, with links to preserved original questions. Extraction, corrected transcription and generated transfer questions are distinguishable. Key provenance, learner-selected answers, instructor marks and proposed rationales remain separate; unresolved keys cannot enter scored practice by guessing. Imported performance, if explicitly captured, is a labeled external observation with unknown assistance where appropriate, not a newly manufactured local attempt. Derived content receives its own identity/demand and cannot inherit the parent's correctness/streak automatically. Preserve import-batch/source-item identity and conversion receipts to reconcile partial/repeated imports or card generation; duplicate detection must not collapse intentionally distinct questions. A returned exam's topic sample is not a full course blueprint. Follow the existing versioned-backup/reader-writer gate before introducing these incompatible fields.

For the photographed EMT pilot, retain page order/regions and explicit question-number alignment to the answer sheet. Store a supplied total-wrong count as an aggregate observation, never fabricated item-level results. Record reported open-note context independently of unknown actual assistance use; later local open-note review and optional closed-note retrieval are separate runs. Whether the answer sheet is learner responses or an authoritative key must be resolved from the supplied material, not its filename or the total score.

**Reuse and export.** Link the same artifact from multiple treatments; change it centrally only through reviewed revisions. A lesson may pin a revision or show an available-update notice. Source citations remain granular to passages, nodes, slides or data where supported. Presentations/PDFs/images are derived renditions linked to a particular content revision; keep the semantic editable content and exact source material. Bundles include required media/runtime assets or clearly state a missing dependency, with a usable text/table fallback. Offline availability is verified, not inferred from an iframe preview.

**Storage and compatibility gate.** Reuse per-record `objects`, `history` and content-addressed `blobs`; add logical kinds/validators deliberately. Storage schema v2, in-memory `Workspace.schema: 1`, backup manifest version 2 and artifact-spec versions are separate numbers today. Before introducing incompatible graph/payload records, define a content-model version and emit a newly versioned backup envelope (planned version 3, retaining the zip/media layout) so current exact-version v1/v2 readers refuse it instead of losing fields. Continue importing v1/v2 backups. Validate required kinds and references before mutation; preserve unknown material only as explicitly inert data or refuse it visibly. A marker ignored by old clients is not sufficient writer protection. Establish a compatibility rollout that makes old clients read-only/refused, or isolate the new content store; verify the concrete choice before allowing new-format writes. This physical rollout choice remains an implementation design gate, not a requirement to repeat the media migration or change the stable origin.

**Concurrency and replay.** Editing/acceptance checks base revisions and workspace generation. Job retries and repeated acceptance use stable request/receipt keys, with no duplicate course attachment, artifact or external note. Partial output remains a draft. An interrupted external action is reconciled against a receipt/provider state before retry. Cancelled/stale jobs cannot apply late results. A changed renderer retains a supported old runtime or explicit inert fallback; it must not silently reinterpret historical grading.

**Runtime state handoff (scout S4).** Before voluntary navigation, export or renderer disposal, request a run-specific snapshot, validate it, commit through the existing host storage path, then acknowledge saved state. Renderer flush and host commit are separate receipts. Correlate run/content/runtime revision, request ID and monotonically increasing state sequence; duplicate/old reports cannot overwrite newer state or append an attempt twice. On flush/commit failure retain the last confirmed state, show the unsaved draft and offer recovery without claiming success. Export must identify any unconfirmed work rather than silently call the prior snapshot current. Incremental checkpoints cover abrupt termination; an asynchronous unload save is not guaranteed. Automatic renderer parking remains a measured later optimization, not a correctness dependency.

**Calculations and authored acceptance checks (scout S2/S3/S5).** Derived results carry input/run/content/runtime identity; edits make dependent output stale until the matching calculation completes. Out-of-order results and runtime failures never become current graded responses. Persist stable semantic controls and frozen problem instances rather than compiler-internal signal names or seeds alone. Exercise-family tests use the normal supported parse/grade path with independent known correct/wrong/invalid cases; a finite test set does not prove all variants correct. Builder packs separate structural validity, source fidelity and human learning/accessibility review. These checks and generated sample answers produce no learner evidence. Implement simple pure calculations/checks before adding framework dependencies.

**UI state and navigation.** [Roadmap UX1-UX5](archive/2026-12/ROADMAP_2026-12-11.md#ui-flows-and-product-quality) own planned flows. Pane widths, density and theme are preferences; semantic controls, scratch responses and disclosure remain run state. Source-return context identifies the exact revision/selection and originating lesson step/result. Layout changes or optional assistance must not reset a run, accept an artifact or bypass assessment restrictions. A reviewable source relocation may flag linked cards/content stale but cannot update Anki or rewrite original attempts.

**Course navigation and optional desktop boundary, October 21 planning.** [T1-T5](archive/2026-12/ROADMAP_2026-12-11.md#course-centered-ui-desktop-features-and-visual-character) extend the same owners. Course homes and deep links resolve stable object/revision/run identities; recents, pinned courses, active panes and visual effects are preferences/navigation state, not content copies or learning evidence. Capture retains source/selection identity and an editable course target. An external file remains linked or copied according to C9's explicit contract; re-read creates a reviewable revision, while write-back remains separately invoked. Markdown/static exports are derived views unless a later explicit design establishes a synchronization authority. Desktop file access does not replace the current transactional store. A desktop profile/custom origin cannot silently reuse the browser's IndexedDB: choose and verify a backup-transfer/shared-service design before allowing cross-client writes, preserving conflict protection and reader compatibility. Keep web authentication sessions, machine paths/permissions and runtime secrets separate from portable learner data. Embedded sites, if later trialed, receive no learning-store or privileged bridge access. The later authorized [T1-T5 implementation](COURSE-WORKSPACE-IMPLEMENTATION-2026-10-21.md) now supplies a separate-profile Electron trial and an explicit validated backup-transfer route. Persistent root synchronization/write-back and embedded sites remain unimplemented. No learner-schema migration was needed: course associations and the bounded example spec are ordinary Markdown note content, and the transactional learning store is unchanged.

**Tool construction boundary.** Start with portable declarative packages containing content specs, source refs, media hashes, runtime requirements and validation results. Imported HTML is not trusted application code. Any later generated-code runtime gets isolated origin/process, explicit message contracts and resource/network limits, without access to Lumen's store or credentials. Harness validators and hooks support this boundary; they do not replace OS/browser isolation or the Lumen grading authority.

## Backup v2

- Format: a store-only zip (`.lumen.zip`) with `manifest.json` (`format: "lumen-backup", version: 2`, workspace minus media, a list of blob hashes and sizes) and `media/<sha256>` files.
- Writing: built from Blob parts with a streaming CRC-32, so no single string ever holds the library. Downloaded via an object URL.
- Reading: parse the central directory with `File.slice`, read only `manifest.json` as text, validate it with the existing nested validators, then stream each media entry, check its hash, and write it to `blobs` before committing objects in one transaction. A hash mismatch or missing entry refuses the restore before anything is written.
- The 150 MB cap goes away. Limits become per entry (manifest under 300 MB of text) and are checked before export, never only at restore.
- v1 JSON backups still import through the old path. Exporting v1 is dropped, because v1 cannot represent large libraries safely.
- Implementation: about 150 lines of zip code written in-house. Using `fflate` instead would mean a new runtime dependency, which needs your yes.

## Anki bridge (after the migration, separate unit)

Historical October 16 inspection against the bundled AnkiConnect in `anki-weibao` (`qt/aqt/weibao/ankiconnect_vendor`) found the operations below and a loopback origin rule. Reverify the actual API, CORS and isolated-profile configuration before implementation; this planning pass did not reopen that repository or connect to Anki.

- **Link.** Planned link fields include `{ profileBinding, noteId, cardIds, deck, noteType, exportedRevision, exportedAt, exportedSnapshot }`; the profile binding is explicitly verified, and the last exported snapshot supports a three-way diff. Each note carries a stable Lumen card identity tag; verify tag uniqueness within the bound collection before update. This extends the original proposed `Card.anki` shape and remains unimplemented.
- **Send.** Choose deck and note type, then map fields (front, back, optional source and image). Preview the exact notes, check duplicates with `canAddNotesWithErrorDetail`, then send with `addNotes` and store media with `storeMediaFile`. The preview is the acceptance step, mirroring the fork's Capture flow. Nothing is sent without that click.
- **Read back (read-only).** "Refresh from Anki" pulls supported card/review observations into revision-linked `ankiEvidence` history, stamped with fetch time and collection/profile identity. The progress view labels this "from Anki" and shows freshness/coverage. Interpret scheduling fields under their documented queue/card semantics, never assume every `due` value is a Unix timestamp. This is card recall evidence, not automatic completion or mastery of its linked objectives or success on Lumen assessments.
- **Scheduling rule (D1).** A card linked to Anki gets no Lumen due date. Lumen's card modes still work for practice and record attempts as practice evidence. Quick sets never sent to Anki keep Lumen's simple scheduler. MC questions keep Lumen's scheduler.
- **Edits.** If a linked card's revision moves past `exportedRevision`, Lumen shows "Anki copy is older" and offers an explicit update via `updateNoteFields` with a diff preview. It refuses notes tagged `weibao::protected::*`, because AnkiConnect writes bypass the fork's protection. Lumen never deletes Anki notes.
- **Unavailable Anki** shows a clear state. Nothing in Lumen depends on Anki running.

### V5 integration with graph and artifacts

| Concern | Planned rule and acceptance case |
| --- | --- |
| Minimal dependency | Requires M1's stable card/content/objective references and evidence mapping, not every representation renderer or advanced course editor. Standalone sets can export without a course. |
| Export scope | Export only reviewed card fields/media with citations and a pinned source/artifact revision. A diagram may have an explicit static rendition for Anki; do not send active HTML/JavaScript as a presumed portable interactive tool. The workbench keeps the full artifact. |
| Identity and restore | Scope links by a verified collection/profile binding plus Lumen card identity and note mapping. A restored backup must not write into a different collection using coincidentally matching numeric IDs. Mark unverified links disconnected until reconciled. |
| Retry and duplication | Preflight, tagged identity, per-note receipts and explicit reconciliation cover partial batches and interrupted sends. Repeating a send/refresh must not duplicate notes or observation evidence. Verify provider review IDs or define a conservative deduplication key; do not assume an exactly-once API. |
| Divergent edits | Diff against both the last exported snapshot and current Anki fields. If both changed, offer a reviewable conflict; do not overwrite either copy automatically. Refuse protected notes; never delete Anki notes. |
| Revision freshness | If a Lumen card materially changes, its old Anki copy/reviews refer to the old revision. Surface staleness until reviewed update; do not apply past recall automatically to the new meaning. Multiple Anki card templates retain their individual observation coverage. |
| Scheduling | Linked cards have no competing Lumen long-term due date. Offline Lumen practice is labeled practice and does not silently reschedule Anki. Lumen's MC/activity scheduling remains local. Exam preparation may recommend extra practice without modifying Anki intervals. |
| Evidence and correction | Keep external snapshots/events with observation time and origin; refreshed source changes or corrections invalidate derived caches rather than rewrite local raw attempts. Preserve pending marks, assistance and provenance in objective-level reports. |

Anki links and observation history are portable learner data; Anki credentials, local service tokens and machine-specific runtime state are not. Profile re-binding and any content update remain explicit actions in a later implementation, never side effects of backup restore.

## Implementation units

| ID | Unit | Executor | Done check |
| --- | --- | --- | --- |
| V1 | v2 stores, diff save, migration with verify, v1 guard and rollback | Strong model, high | fake-indexeddb tests: migrate `text` and `media:S`, field-for-field equality, generation conflict across stores, old-build write refused; browser: upgrade an isolated profile seeded with v1 data |
| V2 | Blob media, `useBlobUrl`, ref snapshots, reclaim action | Strong model, medium | heap check G2; images and PDF originals open and download byte-exact |
| V3 | Backup v2 zip export and restore | Strong model, high | G3 at media L and a 1 GB tier; corrupt and missing entry refused before any write |
| V4 | Course graph contracts, bounded legacy conversion and minimal editing, with reusable artifact/lesson references | Substantive design/implementation judgment | M1; migrated course flows and frozen old evidence remain intact; reader/writer gate passes before new-format writes |
| V5 | Anki bridge plus labeled evidence projection | Substantive integration judgment | M3 against an isolated profile only: send/retry, duplicate refusal, refresh, conflict/protection handling, profile mismatch and disconnected recovery |

V1-V3 are complete within their recorded evidence. Current order is [ROADMAP.md M1-M5](../ROADMAP.md#sequence-and-acceptance-gates): V4 contracts first; workbench/representations and V5 can each follow those shared contracts. A new representation is not a reason to rerun the slow unchanged storage baseline. Changed storage/backup behavior will need targeted migration, corruption, old-reader/writer and fresh-profile restore checks. All implementation remains on hold.

## Not changing

Engine grading and scheduling rules (apart from D1's routing), assessment contracts, AI acceptance rules, the stable origin, and no telemetry or accounts.

## As built (V1-V3)

- **Zip:** written in-house (`src/zip.ts`) rather than with `fflate`. It composes the archive from Blob parts and reads entries as lazy file slices, so media never has to sit in JS memory, which `fflate`'s streaming API would require.
- **No upgrade screen and no rollback button.** The v1 database is left unchanged, so a download-first prompt adds nothing. Rollback means running an older build, which reads the untouched v1 data. Changes made after the upgrade exist only in v2 and in v2 backups.
- **D2 relaxed for the course graph.** With per-record storage, the V4 shape change is a cheap in-place rewrite of course records, not a second whole-library migration.
- **Failure path.** If the upgraded copy does not reread identically (key-order-insensitive) or a media hash is missing, the v2 database is deleted and the app keeps saving to v1, showing a notice.
- **Reclaim** lists blobs unreferenced by the workspace and the Undo snapshot, and asks before deleting them.
- **Existing browser proofs** under `scripts/verify/` that download a JSON backup need updating to `.lumen.zip` before their next run.

## Open questions

- **Q1, Q2** answered: approved; zip chosen on merit (in-house, see As built).
- **Q3** The 127.0.0.1:5173 preview still runs an old build against your real data. The migration first runs there only when you say so, after V1-V3 pass on isolated profiles.
