# Question format

How to write a Lumen question by hand. One section per format, 19 in all.

## The file

A course folder has one or more question files, listed under `questions` in `course.json`. The command `node scripts/course/build-course.mjs <folder>` reads them. Add `--check` to validate without writing.

```text
{ "id": "...", "title": "...", "items": [ question, ... ] }
```

## Shared fields

| Field | Needed | Meaning |
|---|---|---|
| `id` | yes | Unique across all question files in the course. No `:` or `=`. Keep it stable. |
| `format` | yes | One of the 19 names below. |
| `prompt` | yes | The question text. |
| `options` | by format | `{ "id", "text", "rationale" }`. At most 30. |
| `rows` | by format | `{ "id", "text", "rationale" }`. |
| `key` | yes | List of strings. The encoding depends on `format`. |
| `explanation` | yes | Shown with the feedback. May be `""`, except for `short-answer`. |
| `hints` | no | List of nonempty strings. |
| `case` | no | `{ "id", "text" }`. Shared stem. Questions with the same case `id` stay together. Repeat the same `text` on each. |
| `calculator` | no | `"basic"`, `"scientific"` or `"graphing"`. Omit for none. |
| `image` | no | `{ "file", "alt" }`. A path inside the course folder, written with `/`. PNG, JPEG, GIF or WebP, not SVG. `alt` is required. |
| `source` | yes | `{ "id", "excerpt" }`. `id` is a source listed in `course.json`. `excerpt` must appear word for word in that file, punctuation and line breaks included. |
| `guideItem` | no | A study guide item, such as `"Q2"`. It needs a guide in `course.json`. Do not use a collected-work item. |
| `check` | no | `{ "reviewer", "date": "YYYY-MM-DD", "basis" }`. All three are needed. |

The builder fills in the grading rule, revision and status. Do not write them. Any field not listed here is rejected, including inside `options`, `rows`, `case`, `source`, `image` and `check`.

A question without `check` arrives as an unreviewed draft. With `check` it can be practised and is labelled "AI-checked".

Rules for every format:

- Every option and row has an `id`, nonempty `text` and a `rationale` string. The rationale may be `""` unless a section says otherwise.
- Option ids are unique. Row ids are unique. Do not put `=` in any id.
- Option texts must differ after ignoring case and extra spaces. Only `cloze` allows repeats.
- `rows` is allowed only on `category-sort`, `options-table`, `matching`, `cloze` and `answer-reason`.
- Numbers in keys are strings: `"3.5"`, not `3.5`. No thousands separators, fractions or units.

## Choosing a format

| Format | The learner | Use it when |
|---|---|---|
| `single-choice` | picks one option | one answer is clearly best |
| `multiple-response` | picks a stated number of options | several options are true |
| `category-sort` | drags items into categories | several items belong to a few groups |
| `options-table` | picks a column for each row | the same choices apply to several statements |
| `matching` | pairs prompts with answers, each used once | terms map one to one onto meanings |
| `build-list` | picks the steps that belong and orders them | they must also reject wrong steps |
| `ordering` | orders every step | the order is fixed |
| `tiered-order` | orders steps where some tie | some steps may go in either order |
| `fill-blank` | types one term | recall of a name or word |
| `exact-text` | types exact text | program output or commands, where case and spaces count |
| `cloze` | types several blanks | several linked facts in one passage |
| `answer-reason` | picks an answer, then a reason | a lucky guess should not count |
| `short-answer` | writes, then self-marks against a rubric | the answer is an explanation |
| `numeric` | types a number | a calculation with a unit |
| `number-line` | drags a marker | placing a value on a scale |
| `matrix` | fills a grid of numbers | the answer is a matrix, table or vector |
| `plot-points` | plots points on a grid | reading or drawing a graph |
| `polynomial` | types an expression in x | any equivalent algebraic form should count |
| `hotspot` | clicks on an image | the answer is a place in a picture |

## single-choice

`key`: one option id, as `["a"]`.

Limits: 2 to 30 options, exactly one keyed. Options appear in the order you write them, so vary where the right one sits.

```json
{
  "id": "bio-1",
  "format": "single-choice",
  "prompt": "Which organelle makes most of a eukaryotic cell's ATP during aerobic respiration?",
  "options": [
    {
      "id": "a",
      "text": "Mitochondrion",
      "rationale": "Site of oxidative phosphorylation."
    },
    {
      "id": "b",
      "text": "Ribosome",
      "rationale": "Builds proteins."
    },
    {
      "id": "c",
      "text": "Golgi apparatus",
      "rationale": "Modifies and ships proteins."
    },
    {
      "id": "d",
      "text": "Lysosome",
      "rationale": "Digests waste."
    }
  ],
  "key": [
    "a"
  ],
  "explanation": "Mitochondria carry out oxidative phosphorylation.",
  "source": {
    "id": "notes",
    "excerpt": "Mitochondria produce most of the ATP made during aerobic respiration."
  }
}
```

## multiple-response

`key`: every correct option id. Order does not matter. There is no partial credit.

Limits: 2 to 30 options, at least one keyed. The learner is told how many to select. For NREMT-style practice use 2 of 5 or 3 of 6.

```json
{
  "id": "math-1",
  "format": "multiple-response",
  "prompt": "Which of these numbers are prime?",
  "options": [
    {
      "id": "a",
      "text": "2",
      "rationale": "Divisors 1 and 2."
    },
    {
      "id": "b",
      "text": "1",
      "rationale": "Only one divisor."
    },
    {
      "id": "c",
      "text": "7",
      "rationale": "Divisors 1 and 7."
    },
    {
      "id": "d",
      "text": "9",
      "rationale": "Also divisible by 3."
    },
    {
      "id": "e",
      "text": "15",
      "rationale": "Also divisible by 3 and 5."
    }
  ],
  "key": [
    "a",
    "c"
  ],
  "explanation": "2 and 7 each have exactly two positive divisors.",
  "source": {
    "id": "notes",
    "excerpt": "A prime number is a whole number with exactly two positive divisors."
  }
}
```

## category-sort

`options` are the categories. `rows` are the items to sort. `key`: one `"rowId=optionId"` per row.

Limits: 2 to 8 categories, 2 to 12 rows with different texts. Every row needs a nonempty `rationale`. A category may take several rows. All placements must be right.

```json
{
  "id": "phys-1",
  "format": "category-sort",
  "prompt": "Sort each object as a conductor or an insulator.",
  "options": [
    {
      "id": "c",
      "text": "Conductor",
      "rationale": ""
    },
    {
      "id": "i",
      "text": "Insulator",
      "rationale": ""
    }
  ],
  "rows": [
    {
      "id": "r1",
      "text": "Copper wire",
      "rationale": "Copper is a metal, so it conducts and is not an insulator."
    },
    {
      "id": "r2",
      "text": "Rubber glove",
      "rationale": "Rubber holds its electrons tightly, so it is not a conductor."
    },
    {
      "id": "r3",
      "text": "Aluminum foil",
      "rationale": "Aluminum is a metal, so it conducts and is not an insulator."
    },
    {
      "id": "r4",
      "text": "Dry glass rod",
      "rationale": "Dry glass carries almost no current, so it is not a conductor."
    }
  ],
  "key": [
    "r1=c",
    "r2=i",
    "r3=c",
    "r4=i"
  ],
  "explanation": "The two metals conduct. Rubber and dry glass do not.",
  "source": {
    "id": "notes",
    "excerpt": "Metals such as copper and aluminum conduct electric current well, while rubber and dry glass are insulators."
  }
}
```

## options-table

`options` are the columns. `rows` are the statements. `key`: exactly one `"rowId=optionId"` per row.

Limits: 2 to 30 columns, 2 to 12 rows. A column may be used by several rows or none. All rows must be right. If every row text contains `___`, the learner is asked to complete each sentence.

```json
{
  "id": "cs-1",
  "format": "options-table",
  "prompt": "Is each built-in Python type mutable or immutable?",
  "options": [
    {
      "id": "m",
      "text": "Mutable",
      "rationale": ""
    },
    {
      "id": "im",
      "text": "Immutable",
      "rationale": ""
    }
  ],
  "rows": [
    {
      "id": "r1",
      "text": "list",
      "rationale": ""
    },
    {
      "id": "r2",
      "text": "tuple",
      "rationale": ""
    },
    {
      "id": "r3",
      "text": "str",
      "rationale": ""
    },
    {
      "id": "r4",
      "text": "dict",
      "rationale": ""
    }
  ],
  "key": [
    "r1=m",
    "r2=im",
    "r3=im",
    "r4=m"
  ],
  "explanation": "Lists and dictionaries can change in place. Tuples and strings cannot.",
  "source": {
    "id": "notes",
    "excerpt": "In Python, lists and dictionaries are mutable, but tuples and strings are immutable."
  }
}
```

## matching

`rows` are the prompts. `options` are the answers. `key`: one `"rowId=optionId"` per row, each with a different option.

Limits: 2 to 12 rows, 2 to 12 answers. Extra answers act as distractors. Answers are shown shuffled.

```json
{
  "id": "phys-2",
  "format": "matching",
  "prompt": "Match each SI unit to the quantity it measures.",
  "options": [
    {
      "id": "f",
      "text": "Force",
      "rationale": ""
    },
    {
      "id": "e",
      "text": "Energy",
      "rationale": ""
    },
    {
      "id": "p",
      "text": "Power",
      "rationale": ""
    },
    {
      "id": "x",
      "text": "Pressure",
      "rationale": "Measured in pascals."
    }
  ],
  "rows": [
    {
      "id": "r1",
      "text": "Newton",
      "rationale": ""
    },
    {
      "id": "r2",
      "text": "Joule",
      "rationale": ""
    },
    {
      "id": "r3",
      "text": "Watt",
      "rationale": ""
    }
  ],
  "key": [
    "r1=f",
    "r2=e",
    "r3=p"
  ],
  "explanation": "A newton measures force, a joule energy and a watt power.",
  "source": {
    "id": "notes",
    "excerpt": "The SI unit of force is the newton, of energy the joule, of power the watt and of pressure the pascal."
  }
}
```

## build-list

`key`: the ids of the steps that belong, in order. The other options are distractors.

Limits: at least 2 keyed steps and at least one distractor. Options are shown shuffled.

```json
{
  "id": "cs-2",
  "format": "build-list",
  "prompt": "Build the loop that binary search follows on a sorted list.",
  "options": [
    {
      "id": "a",
      "text": "Compare the target with the middle item",
      "rationale": "First step of each pass."
    },
    {
      "id": "b",
      "text": "Discard the half that cannot hold the target",
      "rationale": "Uses the comparison."
    },
    {
      "id": "c",
      "text": "Repeat on the remaining half",
      "rationale": "Continues the search."
    },
    {
      "id": "d",
      "text": "Re-sort the remaining half",
      "rationale": "The list is already sorted."
    }
  ],
  "key": [
    "a",
    "b",
    "c"
  ],
  "explanation": "Compare with the middle, drop the impossible half, repeat. Re-sorting is never part of it.",
  "source": {
    "id": "notes",
    "excerpt": "Binary search compares the target with the middle item of a sorted list, discards the half that cannot hold the target, and repeats on the half that remains."
  }
}
```

## ordering

`key`: every option id, in the correct order.

Limits: 2 to 30 options, all keyed. No distractors. Options are shown shuffled.

```json
{
  "id": "bio-2",
  "format": "ordering",
  "prompt": "Put the stages of mitosis in order.",
  "options": [
    {
      "id": "a",
      "text": "Anaphase",
      "rationale": ""
    },
    {
      "id": "p",
      "text": "Prophase",
      "rationale": ""
    },
    {
      "id": "t",
      "text": "Telophase",
      "rationale": ""
    },
    {
      "id": "m",
      "text": "Metaphase",
      "rationale": ""
    }
  ],
  "key": [
    "p",
    "m",
    "a",
    "t"
  ],
  "explanation": "Prophase, metaphase, anaphase, telophase.",
  "source": {
    "id": "notes",
    "excerpt": "Mitosis proceeds through prophase, metaphase, anaphase and telophase, in that order."
  }
}
```

## tiered-order

`key`: one `"optionId=step"` for every option, where step is a whole number from 1. Options with the same step number may go in either order.

Limits: 2 to 30 options and at least two different step numbers. Options are shown shuffled.

```json
{
  "id": "cs-3",
  "format": "tiered-order",
  "prompt": "Order the steps to build and run a C program made of main.c and util.c.",
  "options": [
    {
      "id": "l",
      "text": "Link the object files",
      "rationale": ""
    },
    {
      "id": "m",
      "text": "Compile main.c",
      "rationale": ""
    },
    {
      "id": "r",
      "text": "Run the program",
      "rationale": ""
    },
    {
      "id": "u",
      "text": "Compile util.c",
      "rationale": ""
    }
  ],
  "key": [
    "m=1",
    "u=1",
    "l=2",
    "r=3"
  ],
  "explanation": "The two compiles are independent. Linking needs both object files.",
  "source": {
    "id": "notes",
    "excerpt": "Each source file can be compiled on its own, in any order. The linker runs after all of them are compiled, and the program can be run only after linking."
  }
}
```

## fill-blank

`options` are the accepted answers. `key`: the ids of all of them.

Limits: 1 to 30 accepted answers. Case and extra spaces are ignored. Punctuation, hyphens and spelling count. Numbers are compared as text, so `7.0` does not match `7`.

```json
{
  "id": "bio-3",
  "format": "fill-blank",
  "prompt": "What is the process by which plants use light to make glucose from carbon dioxide and water?",
  "options": [
    {
      "id": "a",
      "text": "photosynthesis",
      "rationale": ""
    }
  ],
  "key": [
    "a"
  ],
  "explanation": "This is photosynthesis.",
  "source": {
    "id": "notes",
    "excerpt": "Photosynthesis is the process by which plants use light energy to make glucose from carbon dioxide and water."
  }
}
```

## exact-text

`options` are the accepted texts. `key`: the ids of all of them.

Limits: case, spaces and newlines count. Write a newline as `\n`. Leave off the final newline that `print` adds. Two accepted texts cannot differ only in case or spacing.

```json
{
  "id": "cs-4",
  "format": "exact-text",
  "prompt": "What does this Python line print?\n\nprint(3 * \"ab\")",
  "options": [
    {
      "id": "a",
      "text": "ababab",
      "rationale": ""
    }
  ],
  "key": [
    "a"
  ],
  "explanation": "The string is repeated three times with nothing between.",
  "source": {
    "id": "notes",
    "excerpt": "In Python, multiplying a string by an integer n repeats the string n times."
  }
}
```

## cloze

`rows` are the blanks. `options` are the accepted answers. `key`: one `"rowId=optionId"` for every option, so a blank with two accepted answers has two entries.

Limits: 1 to 8 blanks, at most 30 accepted answers in all. Every option belongs to exactly one blank. Every blank needs at least one. Write `___` where the blank sits, or use a short label. Case and extra spaces are ignored, and numbers match by value. All blanks must be right.

```json
{
  "id": "chem-1",
  "format": "cloze",
  "prompt": "Sodium has atomic number 11. Complete the facts about a neutral sodium atom.",
  "options": [
    {
      "id": "a",
      "text": "11",
      "rationale": ""
    },
    {
      "id": "b",
      "text": "eleven",
      "rationale": ""
    },
    {
      "id": "c",
      "text": "11",
      "rationale": ""
    },
    {
      "id": "d",
      "text": "eleven",
      "rationale": ""
    }
  ],
  "rows": [
    {
      "id": "p",
      "text": "It has ___ protons.",
      "rationale": ""
    },
    {
      "id": "e",
      "text": "It has ___ electrons.",
      "rationale": ""
    }
  ],
  "key": [
    "p=a",
    "p=b",
    "e=c",
    "e=d"
  ],
  "explanation": "Atomic number counts protons. A neutral atom has as many electrons.",
  "source": {
    "id": "notes",
    "excerpt": "The atomic number is the number of protons, and a neutral atom has as many electrons as protons."
  }
}
```

## answer-reason

`options` are the answers. `rows` are the reasons. `key`: exactly two entries, the correct option id and then `"why="` plus the correct row id.

Limits: 2 to 8 answers, 2 to 6 reasons with different texts. The learner locks the answer before choosing a reason. Both must be right.

```json
{
  "id": "phys-3",
  "format": "answer-reason",
  "prompt": "A ball is thrown straight up. Ignore air resistance. What is its acceleration at the highest point?",
  "options": [
    {
      "id": "down",
      "text": "About 9.8 m/s² downward",
      "rationale": "Gravity acts the whole flight."
    },
    {
      "id": "zero",
      "text": "Zero",
      "rationale": "Confuses zero velocity with zero acceleration."
    },
    {
      "id": "up",
      "text": "About 9.8 m/s² upward",
      "rationale": "Gravity does not point up."
    }
  ],
  "rows": [
    {
      "id": "g",
      "text": "Gravity acts throughout the flight.",
      "rationale": ""
    },
    {
      "id": "v",
      "text": "The ball is not moving at that instant.",
      "rationale": "Zero velocity does not fix the acceleration."
    },
    {
      "id": "t",
      "text": "The throwing force is still pushing it.",
      "rationale": "The hand stops pushing at release."
    }
  ],
  "key": [
    "down",
    "why=g"
  ],
  "explanation": "Velocity is zero for an instant, but gravity still acts.",
  "source": {
    "id": "notes",
    "excerpt": "With no air resistance, a projectile near Earth has a downward acceleration of about 9.8 m/s² throughout its flight, including at the highest point."
  }
}
```

## short-answer

`options` are the rubric points, one idea each. `key`: the ids of all of them. `explanation` is the model answer.

Limits: 1 to 8 points, nonempty `explanation`. The learner marks their own text. Every point must be met.

```json
{
  "id": "econ-1",
  "format": "short-answer",
  "prompt": "You spend Saturday studying instead of working a paid shift. Explain the opportunity cost.",
  "options": [
    {
      "id": "a",
      "text": "Says it is the value of the best alternative given up",
      "rationale": ""
    },
    {
      "id": "b",
      "text": "Identifies the lost shift pay as that cost here",
      "rationale": ""
    }
  ],
  "key": [
    "a",
    "b"
  ],
  "explanation": "The opportunity cost is the value of the best alternative given up, here the pay from the shift.",
  "source": {
    "id": "notes",
    "excerpt": "The opportunity cost of a choice is the value of the best alternative that is given up."
  }
}
```

## numeric

`options`: exactly one, whose `text` is the unit. `key`: `[value, tolerance]`. The tolerance is absolute and 0 or more. An answer within value ± tolerance is correct.

Add `"convert-v1"` as a third key entry to accept other units. It works only within one group: `mm cm m km`, `mg g kg`, `mL L`, `ms s min h`. Unit symbols are case sensitive here, and the unit in `options` must be one of these.

Limits: the unit text cannot be empty, so a pure number still needs a label. Without `convert-v1` the learner may repeat the unit but cannot use another one.

```json
{
  "id": "phys-4",
  "format": "numeric",
  "prompt": "A cart moves at a steady 20 m/s for 15 s. How far does it travel?",
  "options": [
    {
      "id": "u",
      "text": "m",
      "rationale": ""
    }
  ],
  "key": [
    "300",
    "0",
    "convert-v1"
  ],
  "explanation": "20 m/s × 15 s = 300 m.",
  "source": {
    "id": "notes",
    "excerpt": "At constant speed, distance equals speed multiplied by time."
  }
}
```

## number-line

`options`: exactly one, whose `text` is the unit. `key`: `[value, tolerance, low end, high end, step]`.

Limits: low is less than high, the value lies between them, tolerance is 0 or more and step is above 0. The marker stops only at low plus whole steps. Make sure one of those stops is within tolerance of the value. Validation does not check this.

```json
{
  "id": "chem-2",
  "format": "number-line",
  "prompt": "Mark the pH of pure water at 25 °C.",
  "options": [
    {
      "id": "u",
      "text": "pH",
      "rationale": ""
    }
  ],
  "key": [
    "7",
    "0",
    "0",
    "14",
    "1"
  ],
  "explanation": "Pure water is neutral, at pH 7.",
  "source": {
    "id": "notes",
    "excerpt": "At 25 °C, pure water is neutral and has a pH of 7."
  }
}
```

## matrix

`options`: exactly one, a label for the grid. `key`: `[rows, columns, cell, cell, ...]` with cells listed row by row.

Limits: 1 to 5 rows and columns. Cells are decimals or scientific notation, not fractions. There is no tolerance: values must be equal, though `2`, `2.0` and `2e0` are the same.

```json
{
  "id": "math-2",
  "format": "matrix",
  "prompt": "Compute A + B, where A has rows (1, 2) and (3, 4), and B has rows (5, 0) and (1, 2).",
  "options": [
    {
      "id": "m",
      "text": "Sum matrix",
      "rationale": ""
    }
  ],
  "key": [
    "2",
    "2",
    "6",
    "2",
    "4",
    "6"
  ],
  "explanation": "Add entry by entry: rows (6, 2) and (4, 6).",
  "source": {
    "id": "notes",
    "excerpt": "Matrices of the same size are added entry by entry."
  }
}
```

## plot-points

`options`: exactly one, a label for the graph. `key`: `[x1, y1, x2, y2, ...]`.

Limits: 1 to 8 different points, whole-number coordinates from -5 to 5. The points may be plotted in any order. The learner is told how many to plot.

```json
{
  "id": "math-3",
  "format": "plot-points",
  "prompt": "Plot the points on y = 2x - 1 where x = 0 and x = 2.",
  "options": [
    {
      "id": "g",
      "text": "Coordinate grid",
      "rationale": ""
    }
  ],
  "key": [
    "0",
    "-1",
    "2",
    "3"
  ],
  "explanation": "The points are (0, -1) and (2, 3).",
  "source": {
    "id": "notes",
    "excerpt": "A point lies on a line when its coordinates satisfy the line's equation."
  }
}
```

## polynomial

`options`: exactly one, whose `text` is the answer. `key`: its id.

Limits: one variable, `x`. Integer coefficients only, degree at most 8, at most 128 characters. Use `^` for powers. `2x` and `(x+1)(x-1)` are read as products. No division or decimals.

Any equivalent form is correct. So do not ask the learner to expand or factor: retyping the given expression would pass.

```json
{
  "id": "math-4",
  "format": "polynomial",
  "prompt": "Differentiate f(x) = x^3 - 4x with respect to x.",
  "options": [
    {
      "id": "a",
      "text": "3x^2 - 4",
      "rationale": ""
    }
  ],
  "key": [
    "a"
  ],
  "explanation": "Apply the power rule to each term: 3x^2 - 4.",
  "source": {
    "id": "notes",
    "excerpt": "The power rule says the derivative of x^n is n times x^(n-1), and derivatives of sums are taken term by term."
  }
}
```

## hotspot

`image` is required. `options`: exactly one, describing the target. `key`: `[left, top, right, bottom]`, the correct rectangle in percent of the image, measured from the top left.

Limits: each value is 0 to 100, left is less than right and top is less than bottom. One rectangle. A click on its edge counts. Open the image and check the numbers against it. The `alt` text must describe the layout well enough to answer by coordinates, without naming the answer.

```json
{
  "id": "phys-5",
  "format": "hotspot",
  "prompt": "Select a point in the red part of this spectrum.",
  "options": [
    {
      "id": "t",
      "text": "Red part of the spectrum, 620 nm and longer",
      "rationale": ""
    }
  ],
  "image": {
    "file": "images/strip.png",
    "alt": "A horizontal color strip. Wavelength rises evenly from 400 nm at the left edge to 700 nm at the right edge."
  },
  "key": [
    "73",
    "0",
    "100",
    "100"
  ],
  "explanation": "Red starts near 620 nm, about three quarters of the way along.",
  "source": {
    "id": "notes",
    "excerpt": "Red light has wavelengths from about 620 to 750 nanometers."
  }
}
```

## Before adding `check`

Do these for each question. If one fails, fix the question or leave `check` off.

1. Cover the key and solve it yourself. Your answer must match.
2. Confirm there is one defensible answer. For typed formats, list the other correct wordings.
3. Confirm the excerpt appears word for word in the source and supports the key.
4. Make each wrong option wrong for a stated reason. Put the reason in its `rationale`.
5. Confirm the prompt, hints, case text and image `alt` do not give the answer away.

Then add, for example:

```text
"check": { "reviewer": "your name or model", "date": "2026-12-21", "basis": "Solved without the key; excerpt supports it." }
```
