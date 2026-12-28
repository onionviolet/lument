// Boards to look at first. Everything in them is made up for Lumen, apart from the description of Lumen itself.
import { hideWords, sourceFor } from "./questions";
import { quoteAt, sentenceAt } from "./anchor";
import { blank } from "../model";
import { changeCards, newBoard, type Board, type CardChange, type CardFields, type CardKind, type From } from "./model";

const drawnOf = (text: string) => text.replace(/\{\{([^{}|\n]+)\|[^{}|\n]*\|[^{}|\n]*\}\}/g, "$1").replace(/^#+ /gm, "").replace(/\*\*/g, "").replace(/\n\n+/g, "\n");
/** The place of some words in a card's text, as it is drawn. */
const words = (card: string, text: string, quote: string): From => { const d = drawnOf(text), i = d.indexOf(quote); if (i < 0) throw new Error("Sample words missing: " + quote); return { card, ...quoteAt(d, i, i + quote.length) }; };

const TRAIN = `# 八点的火车

小文和大明约好早上七点半在火车站见面。小文怕迟到，六点就起床了，七点就到了车站。

七点半，大明没来。八点，火车开了，大明还是没来。小文只好坐在外面等他。

八点二十，大明才到。他说：“对不起，我昨天晚上两点才睡，今天七点四十才醒。”

小文说：“没关系，我刚才问过了，下一班火车九点就开。”大明笑了：“太好了！那我们先去喝杯咖啡吧。”

上车以后，小文很快就睡着了。大明一直看着窗外。到了海边，他才叫醒小文。`;

function mandarin(device: string): Board {
  const board = newBoard("才 and 就", device, "full", "sample-cai-jiu");
  const quote = "八点二十，大明才到。", d = drawnOf(TRAIN), at = d.indexOf(quote), s = sentenceAt(d, at), sentence = d.slice(s.start, s.end);
  const reading: CardChange = { id: "train", kind: "reading", set: { place: { x: 0, y: 0, w: 640, h: 0 }, title: "八点的火车", text: TRAIN, by: "you" } };
  const withText = changeCards(board, [reading], device), source = sourceFor(blank(), withText, withText.cards[0], sentence);
  const item = { ...hideWords(source, sentence, { start: sentence.indexOf("才"), end: sentence.indexOf("才") + 1 }), id: "sample-cai-jiu-q1", key: ["sample-cai-jiu-k1"] };
  item.options = item.options.map((o) => ({ ...o, id: item.key[0] }));
  return changeCards(withText, [
    { id: "note", kind: "note", set: { place: { x: 700, y: 95, w: 270, h: 0 }, by: "you", text: "六点 is early for Xiaowen, so 就. Is it about the clock, or about what they expected?", from: [words("train", TRAIN, "六点就起床了")] } },
    { id: "q1", kind: "question", set: { place: { x: 700, y: 350, w: 300, h: 0 }, by: "you", question: { item }, from: [words("train", TRAIN, "才到")] } },
    { id: "w1", kind: "word", set: { place: { x: -246, y: 250, w: 190, h: 0 }, by: "you", word: { text: "只好", reading: "zhǐ hǎo", meaning: "to have no other option but to; to have to", sentence: "小文只好坐在外面等他。" }, from: [words("train", TRAIN, "只好")] } },
  ], device);
}

// ---- How Lumen works ----
const PARTS: { id: string; x: number; y: number; w: number; title: string; text: string; from?: string[] }[] = [
  { id: "screen", x: 0, y: 90, w: 380, title: "1. The screen", text: `Everything you see is a web page drawn with **React**, a library that redraws the parts whose data changed.

You press a button. The screen doesn't save anything itself. It asks for one change: “add this note”.` },
  { id: "library", x: 470, y: 90, w: 380, title: "2. The library", text: `All your work is one big object in memory. The code calls it the **Workspace**.

A change never edits it. It makes a new version and keeps the parts that stayed the same. That is why Undo is cheap: the old version is still there.`, from: ["screen"] },
  { id: "saver", x: 940, y: 90, w: 380, title: "3. The saver", text: `A moment after you stop, the saver compares the new version with the one it saved last. It writes only the parts that differ, into **IndexedDB**, a small database inside the app's window.

Pictures are kept apart and named after their contents, so the same picture is stored once.`, from: ["library"] },
  { id: "rules", x: 470, y: 440, w: 380, title: "4. The rules", text: `Checking an answer and choosing when it comes back are plain functions. They get data in and give data out, and know nothing about the screen.

So the same rules serve flashcards, quizzes and this board. They are also the easiest part to test.`, from: ["library"] },
  { id: "shell", x: 940, y: 470, w: 380, title: "5. The desktop shell", text: `**Tauri** puts the page in a Mac window. A small program written in Rust does what a page may not: choose a folder, write a backup, read words in a picture.

The page can only ask for things on a fixed list.`, from: ["saver"] },
  { id: "helpers", x: 470, y: 760, w: 380, title: "6. The helpers", text: `When you ask Claude or ChatGPT, the shell starts the app you already signed in to, hands it the text you saw, and closes it after the answer.

Its answer comes back as a card that isn't yours until you keep it.`, from: ["shell"] },
];
const TRACE = `Follow one note. You point at a sentence and type. **The screen** (1) asks for one change. **The library** (2) makes a new version with your note in it. The screen redraws just that card. Half a second later **the saver** (3) finds that only this board differs and writes it.

Now close the app and open it again. Which of the six parts does the work, and in what order?`;
function architecture(device: string): Board {
  const board = newBoard("How Lumen works", device, "full", "sample-architecture");
  const card = (id: string, kind: CardKind, set: Partial<CardFields>): CardChange => ({ id, kind, set: { by: "you", ...set } });
  return changeCards(board, [
    card("head", "label", { place: { x: 0, y: -40, w: 900, h: 0 }, text: "Six parts, each with one job" }),
    ...PARTS.map((p) => card(p.id, "reading", { place: { x: p.x, y: p.y, w: p.w, h: 0 }, title: p.title, text: p.text, ...(p.from ? { from: p.from.map((c) => ({ card: c })) } : {}) })),
    card("trace", "reading", { place: { x: 0, y: 440, w: 380, h: 0 }, title: "Try it", text: TRACE, from: [{ card: "screen" }] }),
  ], device);
}

function application(device: string): Board {
  const board = newBoard("Application: river project", device, "feedback", "sample-application");
  const PROMPT = `# Summer field program (made up)

Describe a time you changed your mind about how to solve a problem. What did you notice, and what did you do next? (150 words)

We read for what you noticed. Lists of achievements do not help us.`;
  const FIRST = `Last fall I helped count insects in the creek behind our school. Our plan was to sample the same three spots every week, because that is what the handout said.

By the third week the numbers at one spot had dropped to almost nothing. I thought we had made a mistake. Then I saw that the mowing crew had cut the bank down to the water. I asked if we could add a fourth spot upstream, where the bank was still shaded.`;
  return changeCards(board, [
    { id: "prompt", kind: "reading", set: { place: { x: 0, y: 0, w: 460, h: 0 }, by: "you", title: "What they ask", text: PROMPT } },
    { id: "draft", kind: "draft", set: { place: { x: 540, y: 0, w: 560, h: 0 }, by: "you", title: "Creek", text: FIRST, draft: { ask: "Describe a time you changed your mind about how to solve a problem.", limit: 150, unit: "words", version: 1 }, from: [{ card: "prompt" }] } },
    { id: "idea1", kind: "note", set: { place: { x: 0, y: 380, w: 220, h: 0 }, by: "you", text: "Maybe the bike pump story instead? Funnier, but less to notice." } },
    { id: "idea2", kind: "note", set: { place: { x: 244, y: 380, w: 220, h: 0 }, by: "you", text: "What did I think *before* I saw the bank? Say that first.", from: [words("draft", FIRST, "I thought we had made a mistake")] } },
  ], device);
}
// The samples carry one old time stamp, the same everywhere. A computer that adds them later then never counts as
// having changed them, so it can't undo what was written on them elsewhere.
const WHEN = 1700000000000, STAMP = `${WHEN}-0000-sample`;
const old = (at: Record<string, string>) => Object.fromEntries(Object.keys(at).map((k) => [k, STAMP]));
export const sampleBoards = (): Board[] => [mandarin, architecture, application].map((make) => make("sample")).map((b) => ({ ...b, made: WHEN, at: old(b.at), cards: b.cards.map((c) => ({ ...c, at: old(c.at) })) }));
