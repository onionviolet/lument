# Author a Lumen file course

Open Lumen from the normal app URL and choose **Start file study** on Today. The bundled study course opens on its first Mandarin cue. Switch to **Sort a dispatch handoff** to move through the worked tag variants and try the separate sorting prompt.

**Open course files** accepts one `.course.json` manifest and its Markdown sources. [study-lab.course.json](study-lab.course.json), [train-station.md](train-station.md), [dispatch-handoff.md](dispatch-handoff.md) and [tickets.md](tickets.md) form a complete example. You can also download a saved course's authored files from **Course authoring files**. Those downloads contain material and answer keys. A workspace backup carries private progress alongside its source snapshots.

## Open one lesson note

**Open course files** also accepts a single Markdown note with no `.course.json`. Mark words as `{{word|pinyin|meaning}}`. Each `##` section with marked words becomes a word list (80 words a list at most). The file name can be in any language.

```markdown
# Lesson 0 The station

## 课文

我昨天{{预订|yù dìng|to book; to order}}了两张票。火车八点{{出发|chū fā|set out}}。

## 填空

- 我昨天[[预订]]了两张票。 | 出发
```

A `## 填空` (or `## Blanks`) section is optional. Each line is a sentence with the answer in `[[ ]]`, then `|` and the wrong words. Every answer and wrong word must be marked somewhere in the note. Semicolons in a meaning separate accepted answers. Lumen saves a copy of the note's text for citations and does not change your file. You can select up to eight notes together, such as a word list, its text and a page of blanks, to make one course. To update it after correcting your notes, choose **Update from my notes** and pick the same files. A different set of files makes a new course. History is kept while a word's meaning stays the same. A word shown with an example sentence also starts over if that sentence's paragraph is edited.

## Worked comparisons and multiple choice

Select **Compare 才 and 就**. Move the expected time across eight, then choose **Try multiple choice**. For **Draw two tickets**, switch the replacement rule and inspect one of 100 paired simulations. The lime cells are pairs with two stars. Change the rule while keeping the same pair selected to compare outcomes. If your saved sample predates these activities, choose **Review new sample lessons** before saving the update.

A `choice` lesson has a stable ID, title, source anchor, worked model and one or more questions. For an ordinary question set use a model such as `{"kind":"worked","example":"A square has four equal sides and four right angles."}`. The two interactive models in the example accept the following data.

| Model | Controls |
| --- | --- |
| `timing` | Set the actual arrival `hour` from 3 to 10. The expected time can move two hours in either direction. The Chinese examples are authored variants. |
| `draw` | Set `total` to 2 through 100, `marked` to at least one and less than the total, and `seed` to an integer from 1 through 4294967295. The same seed replays the same pairs. |

Give each question an `id`, `prompt`, `key` and two to eight distinct options. Each option needs an `id`, `label` and `rationale`. The key names one option. Explain when a tempting alternative would fit. An optional `setting` of -1 or 1 lets a learner revisit the example with that condition after a miss. For timing, -1 marks an earlier expectation (才) and 1 a later one (就). For tickets it means keep out or put back.

If your saved sample already has **Compare 才 and 就**, choose **Review timing comparisons** to preview missing times. The update keeps your notes and skips rewritten questions, changed keys, altered choices and existing times. Cancel to keep the course as it is. After saving, an open question finishes on its original revision and the update applies from the next step. The update changes the saved sample only. Your original files stay on disk.

For the Mandarin timing exercise, give a question its own optional `"timing": { "earlier": "08:00", "actual": "09:00", "later": "10:00" }`. Use ordered, same-day 24-hour times. End the prompt with a sentence like `图书馆九点___开门了。` and keep the actual hour or half hour consistent. The comparison fills the blank with 才 for a delayed event, 就 for an early one and neither for an on-time event. It adds final 了 only in the early version. Use this pattern only where all three sentences make sense. Check the keyed expectation against the story. Older questions without these times can still open the introductory example.

Check the examples, answers and citations before sharing. Validation checks structure. It cannot certify teaching accuracy. Attempts use the shared multiple-choice grader and stay in file study history. Opening the source during a question or going back for help marks the check as assisted. The original revision stays available for an interrupted question. Save a private workspace backup for personal history. Authoring downloads include keys and exclude learner responses.

## Editable contract

| Field | Meaning |
| --- | --- |
| `schema`, `id`, `title` | Use `lumen-file-course-1`, a stable course ID and the title shown in Lumen. Use lowercase letters, digits and hyphens for IDs, beginning with a letter or digit. |
| `provenance` | Use `synthetic` for an invented example or `authored` for prepared material. Lumen checks file structure and uses the answer keys the author supplied. |
| `lessons` | In a vocabulary lesson, supply term, pinyin, gloss, example, translation, accepted meanings and source for each word. In a sort, provide named categories, at least two worked variants and a separate challenge with its own IDs, placements and explanation. |
| `source` | Use a reference such as `dispatch-handoff.md#tag-rule`. Start the source with a `#` title and mark the heading with `## The tag is the rule {#tag-rule}`. Keep source names lowercase and select Markdown files named in the manifest. |

Edit a copy in a text editor and reopen it. Leave stable IDs in place when the ideas are the same. Choose new IDs for new learning targets. A manifest-only edit of an existing course uses the already accepted sources. Include any edited source in the same selection so it receives a new snapshot. The review screen reports changes before it saves. Missing anchors, duplicate IDs and impossible placements stop the import.

A vocabulary copy edit keeps the current cue and meaningful recall history. If a cue, accepted meaning or cited section changes, its earlier evidence stays in history, while the old check drops out of the current totals. An unfinished sort stays on the original revision and answer key. The update applies once it is finished. A repeated prompt can show whether a response matched before help. A fresh transfer exercise is needed to judge more than that.

This browser route loads the files you select. Keep the master copies in your own folder. The workspace uses the normal Lumen backup path for moving saved progress between profiles.

### Comparing two draw rules after a miss

For a draw question, give the two rules opposite settings and write their products with the multiplication sign. For three stars among nine tickets, use `3/9 × 2/8` with `setting: -1` and `3/9 × 3/9` with `setting: 1`. Leave the setting off distractors that describe neither rule. Make sure the stem and rationale describe the same bag. The reader checks the two products against each other. It cannot verify the prose.

After a miss on the opposite rule, the learner can switch between both calculations on that question, then return to the original answer review. Other notation still works for grading. If the products cannot be paired, the button identifies the comparison as the lesson example.

### Try a method before the arithmetic

Open [ticket-method.course.json](ticket-method.course.json) and [tickets.md](tickets.md) together in **Open course files**. Compare both settings in the worked example. Try the first question with **Original source** if needed. On return, decide which rule fits a handful of tickets, then try a calculation involving a sealed envelope. The three responses have separate question IDs. A correct rule choice alone says nothing about whether you can set up the product.
