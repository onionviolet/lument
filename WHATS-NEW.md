# What's new

Newest first. "Installed" means it is in the Mac app on the maintainer's computer. "Branch" means it needs the next install.

| Date | What you will notice | Where to find it | Status |
|---|---|---|---|
| 2026-12-21 | Several lesson notes make one course, and **Update from my notes** brings in corrections without losing history. | Today → file study → Open course files | Branch |
| 2026-12-21 | A practice note becomes a study guide: trace code row by row, predict output, or write an answer and compare. | Library → Study guides → Guide file ([format](studio/examples/practice/README.md)) | Branch |
| 2026-12-21 | The course desk (outline, page and drill side by side) has a button. | A course with a guide → Guide tab → Open course desk | Installed |
| 2026-12-21 | One Markdown note with `{{word\|pinyin\|meaning}}` marks opens as word lists and blanks. | Today → file study → Open course files ([format](studio/examples/rehearsal/README.md#open-one-lesson-note)) | Installed |
| 2026-12-21 | File study: Next case is the main button, number keys answer, missed cases come back first, a correct answer and a wrong pick look different, and Back to study is visible. An accepted correction applies once no question is open. | Today → file study | Installed |

## Built but off

| What | Why it is off | What would turn it on |
|---|---|---|
| Study shelf layout (`?shell=study`, or Settings → Layout) | A layout candidate that has not been chosen. | Question: should the shelf, a new design, or today's sidebar be the default? |
| AI help | Uses a paid provider. | Your explicit yes, then Settings. |
| Automatic folder backups | Needs a folder. | Choose one in Settings. |
| Four GitHub `main` commits of December 21: compact desk drills, AI-checked labels, package security updates, courses from plain files | Merging conflicts in the desk drill panel, which changed on both sides. | Resolve `src/desk/Desk.tsx` by hand and recheck the desk. Recommended next. |
| Recognition drill: name the method before solving (`claude/recognition-drill`) | On its own branch since December 6, never merged. | Worth bringing over if you want method drills. It needs a merge and a fresh check. |
| Guide rename and Recently deleted for guides (`claude/guide-trash`) | Unfinished. Waiting on whether purging is allowed. | That decision, then finishing it. |
| Progress page limits (`claude/progress-caps`) | Unfinished. | Finishing and checking it. |
| Uncommitted work in three older worktrees (full roadmap, reader practice, course-first navigation) | Not reviewed, and partly superseded. | A review of each before anything is deleted or merged. |
| Desk and decision mock-ups (`claude/lumen-desk-proto-2026-12-11`, `mockup/owner-decisions`) | Throwaway sketches. | Nothing. Keep for reference. |

Update this file in the same commit as any change to what a learner sees or what is off.
