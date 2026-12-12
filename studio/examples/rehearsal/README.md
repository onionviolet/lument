# Author a Lumen file course

Open Lumen from the normal app URL and choose **Start file study** on Today. The bundled study course opens on its first Mandarin cue. Switch to **Sort a dispatch handoff** to move through the worked tag variants and try the separate sorting prompt.

**Open course files** accepts one `.course.json` manifest and its Markdown sources. [study-lab.course.json](study-lab.course.json), [train-station.md](train-station.md) and [dispatch-handoff.md](dispatch-handoff.md) form a complete example. You can also download a saved course's authored files from **Course authoring files**. Those downloads contain material and answer keys. A workspace backup carries private progress alongside its source snapshots.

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
