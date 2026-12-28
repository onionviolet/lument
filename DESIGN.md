---
name: Lumen
description: A local study app laid out like a design tool. Tabs, a path and a quiet frame around one reading, board or question at a time.
colors:
  bg: "#f0f0f2"
  chrome: "#fafafb"
  surface: "#ffffff"
  text: "#18181a"
  muted: "#5d5d66"
  line: "#dcdce1"
  soft: "#e7e7eb"
  highlight: "#ffec99"
  highlight-ink: "#3a2f00"
  bg-dark: "#1a1a1a"
  chrome-dark: "#000000"
  surface-dark: "#232323"
  text-dark: "#f5f5f5"
  muted-dark: "#acacac"
  line-dark: "#3a3a3a"
  soft-dark: "#303030"
  highlight-dark: "#3b3200"
  highlight-ink-dark: "#ffdf5c"
typography:
  control: { fontFamily: "Inter, -apple-system, 'Segoe UI', sans-serif", fontSize: "13px", fontWeight: 500 }
  body: { fontFamily: "Inter, -apple-system, 'Segoe UI', sans-serif", fontSize: "14px", lineHeight: 1.65 }
  title: { fontFamily: "Inter, -apple-system, 'Segoe UI', sans-serif", fontSize: "22px", fontWeight: 600 }
  reading: { fontFamily: "ui-serif, 'New York', 'Iowan Old Style', Palatino, Georgia, serif", fontSize: "18px and up, set by the reader" }
  reading-han: { fontFamily: "'Songti SC', 'Noto Serif CJK SC', serif", lineHeight: 1.9 }
rounded: { s: "4px", m: "6px", l: "8px" }
frame: { tabs: "36px", path: "42px", rail: "48px", tabs-phone: "46px" }
---

# Design: Lumen

Weibao, December 28, 2026: "it feels like they just have better overall design, I meant like having tabs for different pages, being advanced and more". And: "Everything lives under something else so that its easy to know where the user is?" He sent pictures of Onlook and Gui and asked to "adapt their looks butr for our goals".

The rest of this file is what Claude built from that on the same day. He has not reacted to it yet.

The styles live in `src/style.css` (pages), `src/frame/frame.css` (the frame) and `src/board/board.css` (boards). [docs/UI-FEEL-RULES.md](docs/UI-FEEL-RULES.md) covers corners, motion, hover, tooltips and words. `src/ui-feel.test.ts` checks what a test can check.

## Where the look comes from

| Project | What Lumen took from it | Read at |
|---|---|---|
| [Onlook](https://github.com/onlook-dev/onlook) (Apache-2.0) | The frame: 36 px tabs that shrink and fade long names, an icon rail, a black frame around a dark gray work area, one 42 px line of headers across the window, half-pixel hairlines, a tool bar floating over the canvas, panels that fold without moving the work, one color for whatever is picked | [`8240281`](https://github.com/onlook-dev/onlook/tree/8240281/apps/studio/src/renderer/src): `layout.ts`, `theme/studio.css`, `chrome/tabs/`, `rail/`, `panels/rowGeometry.ts`, `canvas/CanvasModeSwitch.tsx` |
| [Gui](https://github.com/brijr/gui) (Apache-2.0, Copyright 2026 Bridger Tower) | The light look, text steps of 11, 12, 13 and 15 px, corners of 4, 6 and 8 px, short fades, and tools that lose their words before they lose their place | [`888f5f5`](https://github.com/brijr/gui/tree/888f5f5/src/renderer/src): `styles.css`, `app/toolbar-fit.ts`, `app/tab-strip.tsx` |

Lumen's code is its own. Sizes and behavior were adapted and no file was copied, so nothing here needs their license text. If a file is ever copied, keep its header, add the license and notice, and mark what changed. Their names, logos and artwork are not ours to use.

What makes it a study app and not a design tool: the work area holds a page to read or a question to answer at reading size, the picked color is a highlighter, Today leads with what is due, and the panel lists courses and readings instead of layers.

## The frame

```
 ▢ │ ☀ Today │ ▤ Reading ✕ │ ▦ Board ✕ │ +            ✓  ⌕  +  Back up     tabs
 ☀ │ Courses       │ ↰  Courses / Course / Readings / This one   Overview …   path
 ▦ │  Course       ├───────────────────────────────────────────────────────
 ▤ │   Readings    │
   │ Boards        │                    the work
rail     panel
```

| Part | What goes there |
|---|---|
| **A tab** | Something you come back to where you left it: a reading, a note, a study file, a board, a set of cards or its session, a question run, a guide, a course. Today is always the first tab and can't be closed. |
| **One shared tab** | Places you pass through to find something: Library, Practice, Progress, Settings. They take turns in one tab, so looking around never fills the strip. |
| **The rail** | The six places: Today, Courses, Boards, Practice, Library, Progress. Settings and the look sit at its foot. |
| **The panel** | What is inside the course you are in, and your boards. It folds, and a board's cards stay where they were on the screen. |
| **The path** | Where you are, every step of it a way back up. The course's or place's other sections sit beside it. |
| **Nothing at all** | One message at a time about backups. No second search box, no greeting, no picture of you, no footer. |

- A tab keeps its place in the text. Tabs and their places survive closing Lumen. Lumen still opens at Today.
- Tabs that share a name say what each one is in front of it: Course, Reading, Cards. Two of the same kind say their course.
- A yellow dot on a tab means practice was begun and not finished.
- During a test the tabs, the panel and the search are off until it is handed in or left.
- On a phone the rail and the panel come in from the side, the tabs scroll and the path shows the course and the thing.
- Dialogs lie over everything, the frame included.
- In the Mac app the tabs are the title bar. The window's own buttons lie at its left end, an empty part of the strip moves the window, ⌘W closes a tab and ⇧⌘W the window.

## Color

Black and gray around the work, one yellow. Dark is what Lumen starts in, since both pictures are dark. Weibao confirmed dark on December 28 and asked for a toggle: a switch with a moon and a sun, in the strip on a computer and in the drawer on a phone. The choice is kept per device (`src/frame/look.ts`).

- `--chrome` frame, `--bg` work area, `--surface` cards and fields, `--soft` pressed or grouped, `--line` borders, `--hair` hairlines between parts of the frame.
- **Yellow means picked.** `--hl` with `--hl-ink` marks the open row, the chosen option and the words a note points at, in the panel, on the page and on the board alike. It is never decoration and never a button.
- **The one thing to do next** is the filled button: white on dark, near black on light (`--go`). One per view.
- **Right, wrong, flagged** have their own pairs (`--ok`, `--bad`, `--flag`) and are used for answers only.
- **AI** has its own quiet color on boards (`--ai`), so what a helper wrote never looks like what you wrote.
- The older palettes (indigo, forest, parchment) are in Settings under "Color palette". They color the pages and the frame follows. Lumen's own look is stored as no palette at all, so an older Lumen can still open the library.
- No color is written into a component. `ui-feel.test.ts` fails on one, and measures the contrast of both looks.

## Text

Small text is for controls. A reading has its own size.

- Controls 13 px, page text 14, page titles 22, section titles 15. The smallest is 11. Weight doesn't change when something is picked.
- Readings are set in a serif at 18 px or more, and the reader's A− and A+ change it. Latin text holds about 70 characters a line (`33em`), Han text about 34 (`34em`), with Songti and a line height of 1.9. Use em, not `ch`, which is the width of a "0".
- Questions and card faces use the interface face, larger than the controls around them.

## Layout

- A page is one column in the middle of the work area, 880 px for Today and wider for lists. Space in steps of 4.
- Today is in this order: what's next, boards, pick for yourself. The first row of what's next is the way to start. With nothing due it suggests a reading and a set.
- Every study session ends with a way on: practice what you missed, go back to the set, go back to Today.
- Notes beside a reading are a panel of the frame, not a card on the page. Picked words get a box right under them, as on a board: typing writes a note, and the other choices are buttons. A note or highlight is yellow on the words.
- Boards fill the whole work area. Their tools float at the bottom, and undo, AI and options sit in the path line. With less room the tools lose their words, then the zoom goes.
- A PDF on a board opens as its printed page, 820 px wide, with "Page" and "Text" beside its name. The page is white in both looks, so marks on it have their own colors (`--paper-*`). On a phone it opens as text.

## Corners, depth and motion

Corners are `--r-s` 4, `--r-m` 6 and `--r-l` 8, never rounder inside than outside. Cards are flat with a thin border. Only things that float (menus, dialogs, the tool bar, a note box) have a shadow. Motion is `--fast` 120 ms and `--base` 200 ms, only fades, color and movement, and none of it when the system asks for less motion. Tabs, the panel and the next question don't animate.

## Going back

The paper look from before is at the git tag `look-before-1228` (commit `80b0fe7`), with its own `DESIGN.md`. Its colors alone are still in Settings as Parchment.
