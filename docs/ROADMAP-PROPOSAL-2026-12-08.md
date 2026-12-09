# Roadmap proposal, December 8, 2026

*Type: proposal. Audience: the owner (decisions) and whoever picks up the next slice. Nothing here is accepted until the owner says yes. `ROADMAP.md` still owns the sequence, and `PROJECT.md` owns current state. This file changes neither.*

## True goal

Owner's words, dated 2026-12-08: "Study systems that other people can possibly use".

Everything below that sentence is **agent proposal**, including every milestone, band, date, default and rule-out. Where this file describes what the owner wants beyond that sentence, it is an interpretation and is marked as one.

## Where it stands

Checked against code and docs on `origin/main` at `a266338` (PR #83). I read source and docs; I did not run the test suite, the build or the installed app.

1. **Built on main.** Study sets with six modes, 19 question formats, source citations, the lesson reader with Mandarin word help, backups, an MCP server for agents, interactive study guides, exam profiles, exam rehearsal with a miss map, and the course-first shell. The source files exist (`src/exam-profile.ts`, `src/guide-progress.ts`, `src/StudyGuides.tsx`, `src/run-parts.test.ts`). Test counts in `PROJECT.md` are dated November 24 and 25, so I do not restate them as current.
2. **The docs disagree.** `README.md` says guides and Exam Rehearsal are designed but not built, and its history stops at November 26. `PROJECT.md` says they are delivered. `PROJECT.md` Authorization says nothing is pushed, but `origin/main` has merged PRs through #83. Source wins, so the README and that section are stale.
3. **A large body of work is not on main.** The worktree `.worktrees/full-roadmap` (branch `codex/full-roadmap-2026-12-03`, an ancestor of `origin/main`) holds a 4,524-line ledger, `docs/FULL-ROADMAP-2026-12-03.md`, and about 940 uncommitted paths, mostly untracked. By its own account it covers the revisioned course graph, the Anki bridge, syllabus date and exam-fact intake, seeded exercise families and Python tracing. I read its ledger and did not verify any of it. It exists only on this disk, uncommitted, on a base from December 2.
4. **The installed Mac app is unverified.** `PROJECT.md` says the installed app is the November 24 release and the November 25 and later work is not installed. I cannot check that from the repo. The Mac Pinyin Return check and human accessibility review are still owed.
5. **It is a one-person app today.** The README says there is no hosted version or sync, few people besides the owner have used it, the desktop app is not Developer ID signed or notarized, and accessibility is checked with automated scans only. There are no CI workflows in the repo.

## What would make another student pick Lumen

This is the test every milestone below is held to. It is agent proposal.

- **Trust.** A guide or quiz built from the student's own course material, with every item pinned to its source passage and an honest status (draft, reviewed, verified). Generic AI tutors cannot show that.
- **Ownership.** Works offline, no account, free, one backup file, and exports to Anki. A student can leave with everything.
- **Fits how they already study.** Bring a review packet, a syllabus, a lesson folder or a pasted passage. Read, explore, drill, come back to the same spot.
- **No fake precision.** Counts and reasons, never a readiness or pass-prediction score.
- **Respects class rules.** Per-course policy for AI use, collected work and exam windows, so an instructor would not object to it.

## Band 1: Now, 2 to 4 weeks

The window covers finals and the first part of break. Lumen gets small, bounded slices. Each is a scene the owner can watch on the Mac, using real current courses (the Mandarin lesson folder, EMT, politics) with real data untouched and backed up first.

**N1. The current build runs on the Mac.** Back up the profile, install the build from `origin/main`, relaunch. Scene: Today opens, a course with a guide opens on its Guide tab, and the save bar shows a fresh backup. This clears the "not installed" gap in `PROJECT.md` and finally runs the real-route checks it lists as owed.

**N2. A final-exam rehearsal from the owner's own review packet.** Import one real review packet as a guide, set an exam profile, run a rehearsal in exam mode, finish, and click a miss to land on the exact guide block it came from. Scene: results by part, then the miss opening its source line. This is the product's central loop, run once on real material.

**N3. Reader to drill and back, on a Mandarin lesson.** Hover words in a lesson, star the ones that are new, start a drill from the starred words, and return to the same paragraph. Scene: the reader scrolls back to where the drill started. The remote branch `claude/recognition-drill` holds two December 6 commits toward recognition drills; I did not read them, so whether it covers this scene is unverified.

**N4. A fresh profile that needs no vault.** Open Lumen with an empty profile and finish a ten-minute path built only from original sample material: a sample guide, a rehearsal of five questions, a backup. Scene: first launch to first finished quiz with nothing imported. This is the seed of onboarding for anyone else and the first test of the rule that sample content is original.

**N5. One honest front door.** The README and `PROJECT.md` agree with the code, guides and rehearsal appear with screenshots, and the Codex worktree's first slice is landed through a reviewed branch (decision K2). Scene: `npm test` and `npm run proof` pass on a clean checkout of `main`, and the README screenshots match the app.

**N6. A two-minute demo clip anyone can watch.** Record the exam-rehearsal loop on the original sample material only: open the sample guide, run a short rehearsal, miss one question, click through to its source block. Scene: the clip plays from the README with no sign-in and no real data on screen. A public demo profile (a sample backup file anyone can restore) is the Band 2 follow-up. It rests on N4's sample material and follows K6's headline choice.

## Band 2: About 3 months

Aim: one person who is not the owner studies a real course with Lumen and says whether it helped. Milestones are in dependency order.

**T1. First outside learner, watched.** A classmate runs Lumen on their own Mac on a course the owner does not take (decision K3). They import their own review packet or syllabus. Scene: time from first launch to first useful practice, on a stopwatch, with confusion points written down. Nothing this band is done until this happens.

**T2. Bring your own material wizard.** A guided first run: pick a course name, drop a syllabus, review packet or lesson folder, see the proposed dates, exam facts and guide items before anything is saved, and accept or edit each. Scene: dropping a syllabus file and watching the exam profile fill in with each fact tied to its line. The Codex ledger reports this for syllabi on synthetic data; it needs landing first (K2).

**T3. A guide in minutes, from any assistant.** With the MCP server and the bundled study-sheet skill, a student pastes a review packet into an assistant and gets a reviewable guide in Lumen. Scene: paste, wait, open the Guide tab, check one item against its source. Keys the assistant wrote stay `draft` until the student reviews them.

**T4. A packaged Mac app a stranger can open.** A release build with a one-page install note, and signing and notarization if K4 says yes. Scene: download on a Mac that has never seen Lumen, open it, and get past the first-launch warning with the note. The default avoids paid accounts until the owner decides.

**T5. Your data, in plain view.** A **Your data** panel that says where the profile lives, that nothing leaves the device unless AI is turned on and a provider is configured, and offers one-click full export and full delete. Scene: press delete on a test profile and see the folder empty. Add several profiles on one Mac (a dorm laptop) with no cross-reading.

**T6. A second kind of subject.** Run the guide and rehearsal on a math or CS review packet, using the checked-answer families and Python checks that the Codex ledger reports, once landed. Scene: a worked problem with a fresh variant and a correct check. This keeps Lumen from being an EMT-and-Mandarin tool.

**T7. A human accessibility pass.** The owner or a volunteer runs the quiz, the guide and the reader with VoiceOver and keyboard only. Scene: a recorded run with the failures listed. This replaces automated-only claims in the README.

## Band 3: 1 year and beyond

Not tied to a date. Each item assumes models keep getting better at building material and worse at being trusted without checks, so the verification layer is the product. These are scenes to aim at, not commitments.

**Y1. A class shares a pack.** An original guide plus question pack is exported as one file with a provenance and rights label, and a classmate opens it. Scene: two Macs, one pack, every item still pinned to its source and its review status intact. Packs carry original or licensed material only.

**Y2. An instructor's review becomes a guide on the day it is posted.** Drop the instructor's PDF; the guide appears with items in the instructor's own numbering, the exam profile fills from stated format, and the policy lock applies. Scene: a new review sheet and a finished guide with a visible diff against the earlier revision.

**Y3. Planning with reasons.** Today builds a week from exam windows, misses and spacing, and every row says why it was chosen. A model may propose; deterministic code schedules and grades. Scene: change an exam date and watch the plan rearrange with reasons.

**Y4. Local models do the generating.** Variants, explanations and drafts come from a model running on the Mac, with deterministic checkers deciding what counts as correct. Scene: airplane mode, a new fresh-variant question, a checked answer.

**Y5. Folder sync with no server.** Profiles sync through a folder the student already controls, encrypted, with conflicts shown rather than merged silently. Scene: edit a card on one Mac and see it on another with the conflict screen working.

**Y6. Teach-back and voice.** Explain a concept aloud, get feedback tied to the source passage, and keep fluency separate from correctness as the plan already requires.

**Y7. More platforms.** A Windows build from the same Tauri code, then a tablet reader. Scene: the same backup restoring on both.

**Y8. A study-system toolkit.** The guide format, the checker contract and the review rules become a documented spec that another developer can build a subject on. Scene: a stranger adds a subject module from the docs alone.

## Rules out

The ambition above excludes these. Each is agent proposal.

- Shipping third-party question or textbook content (AAOS, Jones & Bartlett, Albert, other paywalled banks). Onboarding uses original sample material. Imports stay a user action on their own copy.
- Scraping paywalled sites.
- A readiness, mastery or pass-prediction score without calibrated items.
- AI on by default, and any AI output counting as reviewed before the learner reviews it.
- Accounts, telemetry or analytics by default. A hosted service is not assumed anywhere in this plan.
- Real learner data, backups or credentials in the repository.
- Claiming clinical accuracy for EMT content before independent review.
- Social features such as feeds and leaderboards.
- A rewrite of the stack. React, TypeScript, Vite and Tauri 2 stay.
- Solving collected or graded work for a learner. The exam-window lock stays.

## Decisions

At most seven. Each has a default and what happens if the owner skips it.

**K1. Lift the hold on the broader plan?** `ROADMAP.md` says the broader plan remains on hold. Default: lift it only for the bands above (this proposal), and leave the unbuilt M1 to M5 contracts on hold until a band needs one. If skipped: only already-authorized slices proceed, and Band 1 N1 to N5 still run because they build nothing new. Bands 2 and 3 wait.

**K2. What happens to the uncommitted Codex worktree?** Default: triage it into small reviewed branches off current `origin/main`, smallest verified first, with its ledger committed first so links resolve. If skipped: it keeps drifting from main, two ledgers describe two products, and one disk failure loses it.

**K3. Who is the first outside learner?** Default: one classmate in a course the owner does not take, using their own review packet, watched for under an hour. If skipped: Band 2 has no evidence, and the owner's own use stays the only test.

**K4. How does a stranger get the app?** Default: a release build with an install note for the first-launch warning, no paid Apple account yet, no hosting. Alternatives: pay for signing and notarization, or ship a static web build. If skipped: Lumen stays run-from-source, and T4 does not happen.

**K5. How do multiple people share one Mac or class?** Default: separate local profiles and shared packs. No accounts, no server. If skipped: nothing breaks, and Y1 and Y5 stay unscoped.

**K6. What is the headline subject?** Default: the guide and exam rehearsal built from an instructor's review packet, with the Mandarin reader as the second showcase. This also picks what the N6 clip shows. If skipped: the README keeps describing everything evenly and an outsider cannot tell what to try first.

**K7. Confirm the exam-window lock default (XR6).** `PROJECT.md` already lists this as open. Default: keep the bounded lock as built. If skipped: it stays as built, and take-home exams may be locked longer than intended.

## Proposed edits to ROADMAP.md

List only; nothing is edited here. Apply after K1 and K2.

1. Line 3: replace the sentence saying the broader plan remains on hold with the outcome of K1, and update the date.
2. Add a short **Direction** paragraph near the top with the dated goal quote ("Study systems that other people can possibly use", 2026-12-08), pointing to this proposal.
3. Add a **Status** column to the M1 to M5 table, filled from `PROJECT.md` and the landed work, so the table stops reading as all-future.
4. Replace the "Order: GL1-GL5 ..." line and the reimagine paragraph with a pointer to what shipped, so the sequence does not contradict `PROJECT.md`.
5. Add a **Path to other learners** section with Bands 1 to 3 after the owner accepts them, as milestone IDs distinct from the existing M, C, T, E, D, X and S codes.
6. Under the pilot gates P1 to P5, add an outside-learner gate (T1) after P5.
7. If K2 lands the Codex ledger, link `docs/FULL-ROADMAP-2026-12-03.md` from the sequence section in the same change, so no link points at a file that is not on `main`.

Out of scope for this proposal but found while checking: the README **Planned** and **How it grew** sections and the `PROJECT.md` Authorization paragraph are stale against the code. They are listed, not edited.

## Not verified

- Test counts, build and proof state on current `main` (not run).
- What is installed on the Mac, and any claim that the November 25 and later work runs in the installed app.
- Everything the Codex ledger says it delivered (read, not reproduced). The ledger and its files live only in the uncommitted worktree.
- The `claude/recognition-drill` branch contents (log read only).
- `docs/VISION-GAP-2026-10-16.md`: it exists only as an untracked local file in the main checkout, and calls itself superseded, so it is not linked and not relied on.
- Who directed which repo direction line before November 12. That history is not searchable, so those lines are unverified, not invented.
