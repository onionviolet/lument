# Author a Lumen file course

Open Lumen from the normal app URL and choose **Start file study** on Today. The bundled study course opens on its first Mandarin cue. Switch to **Sort a dispatch handoff** to move through the worked tag variants and try the separate sorting prompt.

**Open course files** accepts one `.course.json` manifest and its Markdown sources. [study-lab.course.json](study-lab.course.json), [train-station.md](train-station.md), [dispatch-handoff.md](dispatch-handoff.md) and [tickets.md](tickets.md) form a complete example. You can also download a saved course's authored files from **Course authoring files**. Those downloads contain material and answer keys. A workspace backup carries private progress alongside its source snapshots.

## Worked comparisons and multiple choice

Select **Compare 才 and 就**. Move the expected time across eight, then choose **Try multiple choice**. For **Draw two tickets**, switch the replacement rule and inspect one of 100 paired simulations. The lime cells are pairs with two stars. Change the rule while keeping the same pair selected to compare outcomes. If your saved sample predates these activities, choose **Review new sample lessons** before saving the update.

A `choice` lesson has a stable ID, title, source anchor, worked model and one or more questions. For an ordinary question set use a model such as `{"kind":"worked","example":"A square has four equal sides and four right angles."}`. The two interactive models in the example accept the following data.

| Model | Controls |
| --- | --- |
| `timing` | Set the actual arrival `hour` from 3 to 10. The expected time can move two hours in either direction. The Chinese examples are authored variants. |
| `draw` | Set `total` to 2 through 100, `marked` to at least one and less than the total, and `seed` to an integer from 1 through 4294967295. The same seed replays the same pairs. |

Give each question an `id`, `prompt`, `key` and two to eight distinct options. Each option needs an `id`, `label` and `rationale`. The key names one option. Explain when a tempting alternative would fit. An optional `setting` of -1 or 1 lets a learner revisit the example with that condition after a miss. For timing it means expect an hour earlier or later. For tickets it means keep out or put back.

Check the examples, answers and citations before sharing. Validation checks structure. It cannot certify teaching accuracy. Attempts use the shared multiple-choice grader and stay in file study history. Opening the source during a question or going back for help marks the check as assisted. The original revision stays available for an interrupted question. Save a private workspace backup for personal history. Authoring downloads include keys and exclude learner responses.

## Editable contract

| Field | Meaning |
| --- | --- |
| `schema`, `id`, `title` | Use `lumen-file-course-1`, a stable course ID and the title shown in Lumen. Use lowercase letters, digits and hyphens for IDs, beginning with a letter or digit. |
| `provenance` | Use `synthetic` for an invented example or `authored` for prepared material. Lumen checks file structure and uses the answer keys the author supplied. |
| `lessons` | In a vocabulary lesson, supply term, pinyin, gloss, example, translation, accepted meanings and source for each word. In a sort, provide named categories, at least two worked variants and a separate challenge with its own IDs, placements and explanation. |
| `source` | Use a reference such as `dispatch-handoff.md#tag-rule`. Start the source with a `#` title and mark the heading with `## The tag is the rule {#tag-rule}`. Keep source names lowercase and select Markdown files named in the manifest. |

Edit a copy in a text editor and reopen it. Leave stable IDs in place when the ideas are the same. Choose new IDs for new learning targets. A manifest-only edit of an existing course uses the already accepted sources. Include any edited source in the same selection so it receives a new snapshot. The review screen reports changes before it saves. Missing anchors, duplicate IDs and impossible placements stop the import.

A vocabulary copy edit keeps the current cue and meaningful recall history. If a cue, accepted meaning or cited section changes, its earlier evidence stays in history, while the old check drops out of the current totals. An unfinished sort stays on the original revision and answer key. Finish it, return to the worked example, then use **Use latest revision** when ready. A repeated prompt can show whether a response matched before help. A fresh transfer exercise is needed to judge more than that.

This browser route loads the files you select. Keep the master copies in your own folder. The workspace uses the normal Lumen backup path for moving saved progress between profiles.
