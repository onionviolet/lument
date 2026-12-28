import { describe, expect, it } from "vitest";
import { layoutPage, markCells, type TableCell } from "./pdf-layout";
import { pagesWithoutText } from "./document-contract";

/** One printed line, as pdf.js reports it: five points wide a letter at size 10. */
const line = (str: string, x: number, y: number, size = 10, fontName = "body") =>
  ({ str, hasEOL: true, width: str.length * size * 0.5, height: size, transform: [size, 0, 0, size, x, y], fontName });
type Item = ReturnType<typeof line>;
/** `count` full lines of 46 letters down a column. */
const column = (name: string, x: number, top: number, count: number) =>
  Array.from({ length: count }, (_, i) => line(`${name} line ${i + 1} `.padEnd(45, "word ") + "x", x, top - i * 12));
const view = [0, 0, 612, 792];
describe("a printed page as text", () => {
  const left = column("Left", 50, 700, 12), right = column("Right", 320, 700, 12);
  it("reads the left column before the right, whatever order the file keeps", () => {
    const want = [...left, ...right].map(l => l.str).join("\n");
    const across = left.flatMap((l, i) => [l, right[i]]);
    for (const order of [[...left, ...right], [...right, ...left], across]) expect(layoutPage(order, view)).toBe(want);
  });
  it("keeps a full-width title above both columns", () => {
    const text = layoutPage([...left, ...right, line("A title over both of the columns", 180, 740, 18)], view);
    expect(text.startsWith("A title over both of the columns\n\nLeft line 1")).toBe(true);
  });
  it("starts a paragraph at an indent and not at a line that is merely short", () => {
    const text = layoutPage([line("The first paragraph opens here and it runs on.", 50, 700), line("It ends.", 50, 688),
      line("The second is set in from the edge and runs", 65, 676), line("back out to the margin on its next line here.", 50, 664)], view);
    expect(text.split("\n\n")).toHaveLength(2);
    expect(text.split("\n\n")[1]).toMatch(/^The second/);
  });
  it("puts table cells between tabs, one row to a line", () => {
    const row = (cells: string[], y: number) => cells.map((c, i) => line(c, 50 + i * 120, y));
    expect(layoutPage([...row(["Quay", "Early", "Late"], 700), ...row(["North steps", "412", "372"], 688)], view)).toBe("Quay\tEarly\tLate\nNorth steps\t412\t372");
  });
  it("leaves notes in the margin beside their paragraph, not mixed into its lines", () => {
    const text = (name: string, top: number) => column(name, 50, top, 5), aside = (name: string, top: number) => ["is set small,", "beside the text."].map((t, i) => line(`${name} ${t}`, 420, top - i * 12, 8));
    const page = [...text("One", 700), ...aside("Gloss A", 700), ...text("Two", 620), ...aside("Gloss B", 620), ...text("Three", 540), ...aside("Gloss C", 540), ...text("Four", 460), ...aside("Gloss D", 460)];
    const flat = layoutPage(page, view).replace(/\n+/g, "\n");
    expect(flat).toBe(page.map(l => l.str).join("\n"));
  });
  it("puts a second half stored first back in its place", () => {
    const early = column("Early", 50, 700, 8), late = column("Late", 50, 560, 8);
    const text = layoutPage([...late, ...early], view);
    expect(text.indexOf("Early line 1")).toBe(0);
    expect(text.indexOf("Late line 1")).toBeGreaterThan(text.indexOf("Early line 8"));
  });
  it("spells out joined letters kept under a font's private numbers", () => {
    expect(layoutPage([line("The \uf001rst \ufb02oor of the o\ufb03ce", 50, 700)], view)).toBe("The first floor of the office");
  });
  it("gives a drop capital back to its word", () => {
    const text = layoutPage([line("T", 50, 670, 40, "cap"), line("he harbor board kept two ledgers all winter,", 74, 700), line("and nobody asked why the totals disagreed.", 74, 688), ...column("Then", 50, 664, 6)], view);
    expect(text.startsWith("The harbor board kept")).toBe(true);
  });
  it("keeps each line of a program on its own", () => {
    const code = ["who | wc", "date", "cd /usr/src"].map((s, i) => line(s, 80, 640 - i * 12, 10, "code"));
    const prose = column("Prose", 50, 700, 4).map((l, i) => ({ ...l, width: l.width + i }));
    expect(layoutPage([...prose, ...code], view)).toContain("who | wc\n\ndate\n\ncd /usr/src");
  });
  it("keeps every letter that can be seen and leaves out text off the page", () => {
    const text = layoutPage([...left, line("Hidden past the edge", 700, 500)], view);
    expect(text.replace(/\s/g, "")).toBe(left.map(l => l.str).join("").replace(/\s/g, ""));
  });
});

describe("a table with several printed lines in a cell", () => {
  /** Whatever way the file stores the page: a row holds entries of one printed line only, no entry is cut up, and nothing is lost. */
  function check(items: Item[], left: Item[] = [], right: Item[] = []) {
    const page = [...left, ...items, ...right];
    for (const order of [page, [...page].sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4])]) {
      const text = layoutPage(order, view), rows = text.split("\n").filter(s => s.includes("\t"));
      for (const row of rows) {
        const cells = row.split("\t").filter(Boolean), y = page.filter(i => cells.includes(i.str)).map(i => i.transform[5]);
        expect(page.some(i => y.filter(v => Math.abs(v - i.transform[5]) < 1).length >= cells.length), row).toBe(true);
      }
      expect([...text.replace(/\s/g, "")].sort()).toEqual([...page.map(i => i.str).join("").replace(/\s/g, "")].sort());
      if (left.length) {
        expect(text.indexOf(left.at(-1)!.str)).toBeLessThan(text.indexOf(items[0].str));
        expect(text.indexOf(right[0].str)).toBeGreaterThan(text.indexOf(items.at(-1)!.str));
      }
    }
  }
  const head = [line("Day", 50, 700), line("Changes", 150, 700), line("Due", 300, 700)];
  const wrap = (s: string, x: number, y: number) => s.split("/").map((t, i) => line(t, x, y - i * 12));
  it("keeps a six line cell and a wrapped header apart from the short cells", () => {
    check([...head, line("this week", 150, 688), line("Mon", 50, 666), ...wrap("One/two/three/four/five/six", 150, 666),
      line("Box", 300, 666), line("Tue", 50, 584), line("Same", 150, 584), line("Tag", 300, 584)]);
  });
  it("never pairs centred or bottom aligned neighbours of another line", () => {
    check([...head, line("Wed", 50, 672), ...wrap("Bring the/tools", 150, 678), line("A", 310, 672),
      line("Thu", 50, 620), ...wrap("Try a/new/hinge", 150, 644), line("Later", 290, 620),
      line("Fri", 50, 598), ...wrap("Set it/aside", 152.5, 598), line("No", 305, 598)]);
  });
  it("keeps entries beside blanks and under a span on their own lines", () => {
    check([...head, line("Mon", 50, 678), ...wrap("Join the/pieces", 150, 678), line("Tue", 50, 644), line("Map", 300, 644),
      line("Open", 150, 622), line("Plans", 300, 622), line("Wed", 50, 600), line("One long entry across the two final columns", 150, 600)]);
  });
  it("keeps the lines of a tight table with two headings", () => {
    const titles = [line("Term", 50, 700, 10, "bold"), line("Work completed", 170, 700, 10, "bold")];
    check([...titles, line("Loop", 50, 688), ...wrap("Replaced a section of the long cord and then/tested it.", 170, 688),
      line("Hook", 50, 664), ...wrap("Bent the last inch of the metal back into/shape.", 170, 664)]);
  });
  it("keeps a narrow table inside its own text column", () => {
    const cells = [line("Bay", 50, 700), line("Work", 110, 700), line("Due", 225, 700), line("A", 50, 680),
      ...wrap("Tighten the/bolts", 110, 680), line("Now", 225, 680), line("B", 50, 648), line("Seal", 110, 648), line("Soon", 225, 648)];
    const text = layoutPage([...column("Before", 50, 780, 6), ...cells, ...column("Across", 320, 780, 16)], view);
    expect(text).toContain("Tighten the\nbolts");
    expect(text.indexOf("Across line 1 ")).toBeGreaterThan(text.indexOf("Soon"));
  });
  it("finishes the left column before a table with staggered baselines on the right", () => {
    const left = column("Left", 50, 700, 14), right = column("Right", 320, 491, 6);
    const table = [line("Stop", 320, 694, 10, "bold"), line("Signal", 418, 694, 10, "bold"),
      line("First", 320, 665), line("The tide reaches", 418, 671), line("the pier.", 418, 659),
      line("Second", 320, 630), line("The inlet fills", 418, 636), line("with water.", 418, 624),
      line("Last", 320, 595), line("The river turns", 418, 601), line("to the east.", 418, 589)];
    const page = [...left, ...table, ...right], text = layoutPage(page);
    expect(text).toContain("The tide reaches\nthe pier.");
    expect(text.indexOf("Left line 14")).toBeLessThan(text.indexOf("First"));
  });
  it("keeps a wide table between pairs of running columns", () => {
    check([...head, line("Mon", 50, 678), ...wrap("Fold the/large map", 150, 678), line("Return to the first shelf", 300, 678),
      line("Tue", 50, 644), line("Open", 150, 644), line("Later", 300, 644)],
      [...column("Above", 50, 780, 6), ...column("Other", 320, 780, 6)], [...column("Below", 50, 610, 6), ...column("End", 320, 610, 6)]);
  });
  it("does not take even spacing for a reason to join lines", () => {
    check([...head, line("Week one", 50, 688), ...wrap("Repair the/door latch", 150, 688), line("Now", 300, 688),
      line("Week two", 50, 664), ...wrap("Mark all/the parts", 150, 664), line("Soon", 295, 664)]);
  });
  it("keeps the lines of a small table with a blank", () => {
    check([...head, line("Mon", 50, 678), ...wrap("Set the/trap", 150, 678), line("Today", 300, 678),
      line("Tue", 50, 644), line("Look", 150, 644)]);
  });
  it("keeps the second line of a heading a line of its own", () => {
    check([...head, line("to bring", 150, 688), line("Mon", 50, 664), ...wrap("A wooden/board", 150, 664), line("Today", 300, 664),
      line("Tue", 50, 640), ...wrap("A spool/of wool", 150, 640), line("Later", 300, 640)]);
  });
  it("keeps definitions and numbered items with their continuations", () => {
    for (const names of [["Loop", "Knot", "Bell"], ["1.", "2.", "3."], ["I.", "II.", "III."]]) {
      const page = names.flatMap((n, i) => [line(n, 50, 700 - i * 36), ...wrap("A very long piece of string that runs around the/whole room.", 140, 700 - i * 36)]);
      check(page);
    }
  });
  it("leaves the previous letterhead and margin note order alone", () => {
    const page = [...wrap("Winter Studio/School of Paper", 50, 760), ...wrap("East Lane/Loft Seven", 420, 760),
      ...column("Paper", 50, 700, 6), line("First note in", 420, 700, 8), line("the margin.", 420, 688, 8)];
    const words = page.map(p => p.str);
    expect(layoutPage(page)).toBe([words.slice(0, 2), words.slice(2, 4), words.slice(4, 10), words.slice(10)].map(group => group.join("\n")).join("\n\n"));
    const across = [...page].sort((a, b) => b.transform[5] - a.transform[5]);
    const paired = [[0, 2], [1, 3], [4, 10], [5, 11]].map(([a, b]) => words[a] + "\t" + words[b]);
    expect(layoutPage(across)).toBe([...paired, "", ...words.slice(6, 10)].join("\n"));
  });
  it("leaves hanging references, a caption and deeply indented verse as prose", () => {
    check([line("Reed, V. The empty field and the old gate.", 50, 700), line("Orchard Press.", 90, 688),
      line("Figure 1. The path beside", 360, 630), line("the orchard gate.", 360, 618),
      line("The stars rise", 50, 580), line("over the orchard", 220, 568), line("and the moon", 50, 556), line("over the gate.", 220, 544)]);
  });
});

describe("ten printed tables whose file says which cell each line is in", () => {
  // A slash is a printed line break. Keep the answer independent of the positions.
  const tables = [
    { size: 10, x: [48, 192, 378], rows: [
      ["Population", "How counted", "Limit"],
      ["People inside at/noon", "Count visitors when/the bell rings.", "Only the location/matters."],
      ["People entering/after noon", "Mark each new/arrival at the gate.", "A return visit/counts twice."],
      ["Readers using/the desk", "Check for papers/left on the desk.", "Ignore the spare/desk by the door."]] },
    { size: 11, x: [45, 247], rows: [
      ["Part of the instrument", "How to identify it"],
      ["A ring behind the/bell", "Trace the rim of the bell/with one finger."],
      ["A wooden lever above/the handle", "Press once and watch the pad/move away from the hole."],
      ["A screw inside the/base", "Find the slot beneath the/round cover."]] },
    { size: 9, x: [48, 152, 300, 439], rows: [
      ["Week", "Field exercise", "What to submit", "Where to meet"],
      ["First/Tuesday", "Record the first/signs of frost.", "One page of/dated sketches", "Beside the old/pump house"],
      ["Second/Tuesday", "Compare the two/banks of the creek.", "A map of both/paths", "At the bend/beyond the mill"]] },
    { size: 12, x: [48, 193, 362], rows: [
      ["Policy", "Benefit", "Cost"],
      ["Shared access/to tools", "Lower costs for/new members", "More time spent/on repairs"],
      ["Private storage/of tools", "Fewer items/lost in transit", "Higher fees for/large lockers"]] },
    { size: 10, x: [46, 137, 355, 446], rows: [
      ["Material", "Preparation", "Mass", "Price"],
      ["Sand", "Pass through the fine sieve/before weighing.", "140 g", "$12"],
      ["Clay", "Leave in a warm room for two/days until dry.", "86 g", "$20"],
      ["Gravel", "Rinse twice and drain.", "320 g", ""]] },
    { size: 11, x: [48, 260, 381], rows: [
      ["Place", "Distance", "Time"],
      ["Road beside the visitor/centre", "3 km", "10:40"],
      ["Crossing beyond the/railway station", "6 km", "11:20"],
      ["Upper platform at the/end of the old wooden/bridge", "7 km", "11:45"]] },
    { size: 10, x: [44, 131, 234, 332, 405], rows: [
      ["Plot", "Start", "End", "Rain", "Field notes"],
      ["A", "08:00", "08:35", "4", "Leaf tips are just/visible above the soil."],
      ["B", "08:45", "09:10", "6", "The lowest corner/remains under water."]] },
    { size: 10, align: 0.5, x: [48, 147, 356], rows: [
      ["Stage", "Task", "Record"],
      ["One", "Collect a leaf from/each of the marked/branches.", "A sketch of/the tree"],
      ["Two", "Compare colours/against the chart.", "A number"],
      ["Three", "Put samples in/paper envelopes.", "A label with the site,/date and name of the/collector."]] },
    { size: 11, align: 0.5, x: [54, 248], rows: [
      ["Location", "Signal to watch for"],
      ["Base of the/first pier", "A blue band disappears/under the water for/three minutes."],
      ["Fence beside the/marsh", "Water covers the/roots of the/nearest bush."],
      ["Lower rail beside/the narrow wooden/bridge", "A reflection touches/the bottom rung."]] },
    { size: 10, align: 1, x: [58, 128, 282, 448], rows: [
      ["Code", "Sample", "Reason", "Action"],
      ["P", "Coarse grain", "The outer layer/has come away.", "Return"],
      ["Q", "Smooth finish/on one side", "The inside still/holds moisture/after drying.", "Wait a day/and retest"],
      ["R", "Fine grain", "No cracks were/found.", "Accept"]] },
  ];
  // Cells wrap because the next column is near. With room to spare the same lines could be records of their own.
  const packed = (rows: string[][], size: number, from: number) => rows[0].reduce<number[]>((x, _, c) =>
    [...x, x[c] + Math.max(...rows.flatMap(r => r[c].split("/").map(l => l.length))) * size * 0.5 + 2.2 * size], [from]);
  for (const { rows, size, x: [from], align = 0 } of tables) it("reads the table headed " + rows[0].join(", "), () => {
    const want = rows.map(row => row.join("\t").replaceAll("/", " ")).join("\n"), x = packed(rows, size, from);
    for (const leading of [1.15, 1.3, 1.5]) for (const space of [4, 8, 14]) {
      const step = leading * size, page: (Item & { cell: TableCell })[] = [], known = rows.map(row => row.map((): TableCell => ({ table: rows, row })));
      let top = 700;
      rows.forEach((row, i) => {
        const cells = row.map(cell => cell.split("/")), height = Math.max(...cells.map(c => c.length));
        cells.forEach((cell, c) => cell.forEach((s, k) => {
          const y = top - step * (k + align * (height - cell.length));
          if (s) page.push({ ...line(s, x[c], y, size, i ? "body" : "bold"), cell: known[i][c] });
        }));
        top -= height * step + space;
      });
      const byLine = [...page].sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4]);
      for (const order of [page, byLine])
        expect(layoutPage(order, view), [leading, space, order === page ? "file" : "line"].join(" ")).toBe(want);
    }
  });
});

describe("pages without text", () => {
  const page = (number: number, text: string) => ({ number, text });
  it("knows a scan by its empty pages or by nothing but a stamp", () => {
    expect(pagesWithoutText([page(1, ""), page(2, " \n")])).toEqual([1, 2]);
    expect(pagesWithoutText([1, 2, 3].map(n => page(n, `Downloaded from the Ossel Library, page ${n}`)))).toEqual([1, 2, 3]);
  });
  it("leaves pages with their own words alone", () => {
    expect(pagesWithoutText([page(1, "Stamp\nThe harbor kept two ledgers."), page(2, "Stamp"), page(3, "Stamp\nNobody asked why.")])).toEqual([2]);
    expect(pagesWithoutText([page(1, "One short page.")])).toEqual([]);
    // A form prints the same questions on every page. That is no scan.
    const form = (n: number) => `Visit ${n}\n` + Array.from({ length: 12 }, (_, i) => `${i + 1}. How did the patient sleep on night ${i + n}, and what was given?`).join("\n");
    expect(pagesWithoutText([1, 2, 3].map(n => page(n, form(n))))).toEqual([]);
  });
});

function odd() {
  return Array.from({ length: 14 }, (_, i) => {
    const y = 700 - i * 12.375, size = [9.76, 10.22, 10.45, 9.99][i % 4];
    return [{ ...line("On the western shore " + i, 42.25, y, size), width: 210.1 + i / 10 },
      { ...line("the harbour opens " + i, 324.75, y, size), width: 204.33 - i / 10 },
      ...(i === 3 ? [{ ...line("*", 282.5, y, 7.25), width: 0 }] : [])];
  }).flat();
}

describe("a grid needs more than matching edges", () => {
  const sheet = (rows: (string | null)[][], xs = [50, 150, 250], gaps?: number[], heading = false, sizes: number[] = []) =>
    rows.flatMap((row, i) => row.flatMap((s, j) => s ? [line(s, xs[j], 700 - (gaps?.[i] ?? i * 12), sizes[j], heading && !i ? "bold" : "body")] : []));
  const header = ["Day", "Task", "Due"], mon = ["Mon", "Cut", "1"], tue = ["Tue", "File", "2"], wed = ["Wed", "Eat", "3"];

  it("keeps each label beside its value on short forms and exam choices", () => {
    const form = (name: string, age: string) => sheet([["Name", name], ["Age", age]], [50, 180]);
    expect([form("Eve", "23"), form("Joe", "24")].map(p => layoutPage(p, view))).toEqual(["Name\tEve\nAge\t23", "Name\tJoe\nAge\t24"]);
    expect(layoutPage(sheet([["A", "B"], ["C", "D"]], [50, 180]))).toBe("A\tB\nC\tD");
  });

  it("keeps smaller captions beside their figures above a credit", () => {
    const page = sheet([["Fig 1", "East"], ["Fig 2", "West"], ["Source: Li"]], [50, 120], undefined, false, [10, 9]);
    expect(layoutPage(page)).toBe("Fig 1\tEast\nFig 2\tWest\n\nSource: Li");
  });

  it("does not turn the spaces in a justified paragraph into columns", () => {
    const words = [["The", "sky", "was"], ["red", "and", "the"], ["air", "was", "dry."], ["Now", "we", "go."]];
    expect(layoutPage(sheet(words, [50, 75, 100], [0, 12, 30, 48]))).toBe("The sky was\nred and the\nair was dry.\n\nNow we go.");
  });

  it("keeps prose stored down each column even with matching headings and line breaks", () => {
    const byColumn = (items: Item[]) => items.sort((a, b) => a.transform[4] - b.transform[4] || b.transform[5] - a.transform[5]);
    const rows = [["News", "Sport"], ["It rained.", "The home"], [null, "team won."], ["We left.", "Fans cheered."]];
    const first = "News\n\nIt rained.\n\nWe left.\n\nSport\n\nThe home\nteam won.\nFans cheered.";
    expect(layoutPage(byColumn(sheet(rows, undefined, undefined, true)))).toBe(first);
    const third = ["Arts", "The play", "sold out.", "We went."];
    expect(layoutPage(byColumn(sheet(rows.map((r, i) => [...r, third[i]]))))).toBe("News\nIt rained.\n\nWe left.\n\nSport\nThe home\nteam won.\n\nFans cheered.\n\nArts\nThe play\nsold out.\nWe went.");
  });

  it("doesn't restart below a conflict when the preceding line is a single word", () => {
    const rows = [header, mon, tue, [null, "sheets"], wed, [null, "soup"], ["Thu", "Buy", "4"], [null, "bread"], ["Fri", "Pay", "5"]];
    const page = sheet(rows, undefined, [0, 18, 30, 42, 60, 72, 90, 102, 120]);
    expect(layoutPage(page)).toBe("Day\tTask\tDue\nMon\tCut\t1\nTue\tFile\t2\n\tsheets\t\nWed\tEat\t3\n\tsoup\t\nThu\tBuy\t4\n\tbread\t\nFri\tPay\t5");
  });

  it("keeps a sparse list with only one gap below a wrapped heading as printed", () => {
    const rows = [["Size", "Setting", "Number of"], [null, null, "passes"], ["Small", "Plain"], ["Large", null, "2"], ["Wide", "Soft", "4"]];
    const page = sheet(rows, undefined, [0, 12, 30, 42, 54]).map((s, i) => i < 4 ? { ...s, fontName: "bold" } : s);
    expect(layoutPage(page)).toBe("Size\tSetting\tNumber of\n\t\tpasses\nSmall\tPlain\t\nLarge\t\t2\nWide\tSoft\t4");
  });

  it("never merges complete records when the space between them shrinks", () => {
    expect(layoutPage(sheet([header, mon, tue, wed], undefined, [0, 18, 30, 48]))).toBe("Day\tTask\tDue\nMon\tCut\t1\nTue\tFile\t2\nWed\tEat\t3");
  });

  it("separates complete records even when one changes face or size", () => {
    const page = sheet([header, mon, tue, wed], undefined, [0, 18, 30, 48]);
    const small = page.map((s, i) => i === 6 ? line(s.str, 50, 670, 9, "small") : s);
    const heavy = page.map((s, i) => i < 6 ? { ...s, fontName: "bold" } : s);
    for (const items of [small, heavy]) expect(layoutPage(items)).toBe("Day\tTask\tDue\nMon\tCut\t1\nTue\tFile\t2\nWed\tEat\t3");
  });

  it("leaves a credit, note or caption close below the first column alone", () => {
    for (const tail of ["Source: Lee", "Note: Loaned", "Figure 3. Tools"]) {
      expect(layoutPage(sheet([header, mon, tue, [tail]], undefined, [0, 18, 36, 48])))
        .toBe("Day\tTask\tDue\nMon\tCut\t1\nTue\tFile\t2\n\n" + tail);
    }
  });

  function splitAtFirstWord({ str, transform, fontName }: Item) {
    const cut = str.indexOf(" "), [, , , , x, y] = transform;
    return [line(str.slice(0, cut), x, y, 10, fontName), line(str.slice(cut + 1), x + 5 * (cut + 1), y, 10, fontName)];
  }

  it("keeps two stories under their own headings when the file reads across the gutter", () => {
    const stories = [["The village news", "The sports page"], ["We left the park", "They won the cup"],
      ["in the dark.", "after five days"], [null, "of bad weather."], ["We went home.", "They drove home."],
      ["We fell asleep.", "The town cheered."]];
    const items = sheet(stories, undefined, undefined, true).flatMap((s, i) => i < 2 ? [s] : splitAtFirstWord(s));
    expect(layoutPage(items)).toBe("The village news\nWe left the park\nin the dark.\n\nWe went home.\nWe fell asleep.\nThe sports page\nThey won the cup\nafter five days\nof bad weather.\nThey drove home.\nThe town cheered.");
  });

  it("keeps independently spaced stories on their own side of the gutter", () => {
    const rows = [["The local news", "The sports page"], ["We left the park", "They won the cup"],
      ["in the dark.", "after five days"], ["We went home.", "of bad weather."], ["We fell asleep.", "They drove home."]];
    const page = sheet(rows, undefined, [0, 16, 28, 44, 60], true).flatMap(splitAtFirstWord);
    expect(layoutPage(page)).toBe("The local news\nWe left the park\nin the dark.\nWe went home.\nWe fell asleep.\nThe sports page\nThey won the cup\nafter five days\nof bad weather.\nThey drove home.");
  });

  it("leaves the top of a wrapped chapter title above its own page number", () => {
    const page = sheet([["Preface", "iii"], ["Winter", "13"], ["Return to"], ["port", "29"]]);
    expect(layoutPage(page)).toBe("Preface\tiii\nWinter\t13\n\nReturn to\n\nport\t29");
  });

  it("leaves complete lines separate when just one column starts a new entry", () => {
    const rows = [["Item", "Status", "Colour"], ["Pencil set", "Sent", "Grey"], ["Book", "paid", "blue"], ["Pen", "Due", "Red"]];
    expect(layoutPage(sheet(rows, [50, 120, 180], [0, 15, 27, 42]))).toBe(rows.map(row => row.join("\t")).join("\n"));
  });

  it("leaves a narrow gap alone when the price would end up in the status cell", () => {
    const rows = [["Pencil", "sent", "5"], ["Book", "paid", "9"], ["Pen", "due", "3"],
      ["Box of", "paid", "18"], ["plain cards"], ["Tape", "due", "4"]];
    const page = sheet(rows, [50, 150, 181], [0, 18, 36, 54, 66, 84], true);
    page.find(s => s.str === "18")!.transform[4] -= 5;
    expect(layoutPage(page)).toBe("Pencil\tsent\t5\nBook\tpaid\t9\nPen\tdue\t3\nBox of\tpaid 18\n\nplain cards\n\nTape\tdue\t4");
  });

  it("doesn't merge two prices when one description begins in lower case", () => {
    const page = sheet([["Item", "Status", "Cost"], ["Pencil", "sent", "5"], ["Book", "paid", "9"], ["Pen", "due", "3"]],
      [50, 100, 160], [0, 15, 27, 42]);
    expect(layoutPage(page)).toBe("Item\tStatus\tCost\nPencil\tsent\t5\nBook\tpaid\t9\nPen\tdue\t3");
  });

  it("reads a verse with a bold opening across each line", () => {
    const page = sheet([["I", "saw", "her"], ["run", "for", "the"], ["old", "oak", "tree."], ["She", "saw", "me"]],
      [50, 80, 110], [0, 18, 30, 48], true);
    expect(layoutPage(page)).toBe("I\tsaw\ther\n\nrun for the\nold oak tree.\n\nShe saw me");
  });

  it("keeps chapter numbers with their titles when the number and title run together", () => {
    const contents = [["8", "Winter", "15"], ["9", "Spring", "20"], ["10 Summer", null, "36"], ["11 Autumn", null, "50"]];
    expect(layoutPage(sheet(contents, [50, 68, 250], [0, 22, 44, 66]))).toBe("8 Winter\t15\n\n9\tSpring\t20\n10 Summer\t36\n\n11 Autumn\t50");
  });

  it("leaves loose verse with a single indented word in the old order", () => {
    const verse = [["I", "saw", "her"], ["run", "for", "the"], [null, "old"], ["red", "oak", "tree."]];
    for (const gaps of [undefined, [0, 18, 30, 48]])
      expect(layoutPage(sheet(verse, [50, 77, 105], gaps))).toBe("I\tsaw\ther\n\nrun for the\nold\nred oak tree.");
  });

  it("starts a record with an empty label when figures repeat under figures", () => {
    const rows = [["Job", "Hours", "Cost"], ["Design", "5", "$60"], [null, "2", "$30"], ["Print", "4", "$90"]];
    expect(layoutPage(sheet(rows))).toBe("Job\tHours\tCost\nDesign\t5\t$60\n\t2\t$30\nPrint\t4\t$90");
    expect(layoutPage(sheet([rows[0], rows[2], rows[1], rows[3]])))
      .toBe("Job\tHours\tCost\n\t2\t$30\nDesign\t5\t$60\nPrint\t4\t$90");
  });

  it("infers an empty corner from repeated labels beside right aligned figures", () => {
    const rows = [[null, "2023", "2024"], ["Maps", "410", "68"], ["Books", "22", "500"], ["Art", "9", "12"]];
    for (const gaps of [undefined, [0, 22, 34, 46], [0, 22, 44, 66]]) {
      const page = sheet(rows, undefined, gaps, !gaps);
      for (const s of page) if (s.transform[4] > 50) s.transform[4] += 20 - s.width;
      expect(layoutPage(page)).toBe("\t2023\t2024\nMaps\t410\t68\nBooks\t22\t500\nArt\t9\t12");
    }
  });

  it("keeps full two column records even when both new entries begin in lower case", () => {
    const rows = [["Bay", "Task"], ["North shore", "Stack boxes"], ["south pier", "pack bags"], ["West", "File"]];
    expect(layoutPage(sheet(rows, [50, 200], [0, 18, 30, 48], true))).toBe(rows.map(row => row.join("\t")).join("\n"));
  });

});

describe("rows told apart by where their cells start and end", () => {
  /** Rows of cells whose lines are split by "/". Align is 0 for level tops, 0.5 for middles and 1 for feet. */
  function set(rows: string[][], xs: number[], { pad = [12] as number[], align = 0, y = 700, faces = ["bold"] as string[] } = {}) {
    return rows.flatMap((row, r) => {
      const cells = row.map(c => c ? c.split("/") : []), deep = Math.max(...cells.map(c => c.length)), top = y;
      y -= deep * 12 + (pad[r] ?? pad.at(-1)!);
      return cells.flatMap((c, i) => c.map((s, k) => line(s, xs[i], top - ((deep - c.length) * align + k) * 12, 10, faces[r] ?? "body")));
    });
  }
  const byLine = (page: Item[]) => [...page].sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4]);
  const both = (page: Item[], check: (text: string) => void) => { for (const order of [page, byLine(page)]) check(layoutPage(order, view)); };
  const tools = [["Tool", "Use it for", "Kept in"],
    ["Hand tools", "", ""], ["Awl", "Making a start/for each screw", "Drawer one"], ["Bradawl", "Small holes", "Drawer two,/at the back"],
    ["Power tools", "", ""], ["Drill", "Wide holes in/thick boards of/any wood", "Top shelf"], ["Sander", "Flat faces", "Low shelf"]];

  it("never joins records set as close as the lines of a cell", () => {
    // There is no more space between two records than inside one.
    const rows = [["Port", "Notes"], ["Alder", "Shut all/winter"], ["Bray", "Open"], ["Corrin", "Ask at/the inn"], ["Dunmore", "Open"]];
    for (const align of [0, 0.5, 1]) both(set(rows, [50, 200], { pad: [0], align }), text => {
      for (const l of text.split("\n")) expect(["Alder", "Bray", "Corrin", "Dunmore"].filter(p => l.includes(p)).length).toBeLessThan(2);
      expect(text).not.toMatch(/winter Open|inn Open/);
    });
    const blank = [["Port", "Notes"], ["Alder", "Shut all winter"], ["Bray by the low/stone quay", ""], ["Corrin", "Ask at the inn"]];
    both(set(blank, [50, 250], { pad: [0] }), text => expect(text).not.toMatch(/Alder Bray/));
  });
  it("keeps a side note out of the paragraph beside it when a table shares the page", () => {
    // Stored line by line, the note's lines alternate with the paragraph's.
    const text = Array.from({ length: 9 }, (_, i) => line(`The body goes on for line number ${i} of a full page.`, 50, 740 - i * 13));
    const note = ["Bring your notes on the", "opening hours example", "every week, and the one", "from last week too"].map((t, i) => line(t, 320, 746 - i * 13));
    const rows = [["Term", "Meaning", "Guards against"], ["Frame", "The list from/which people/are drawn", "Reaching only/the easy"], ["Strata", "Groups drawn/from in turn", "A small group/lost by chance"], ["Loss", "Those who leave/before the end/of a study", "Counting who/stayed"]];
    both([...text, ...note, ...set(rows, [50, 170, 320], { y: 600, pad: [12] })], out => {
      expect(out).toContain(text.map(l => l.str).join("\n"));
      expect(out).toContain(note.map(l => l.str).join("\n"));
      expect(out).toMatch(/The list from\nwhich people\nare drawn|\nFrame\tThe list from\tReaching only\n/);
    });
  });
  it("keeps every value under its own heading and every record on its own, with blanks anywhere and any capitals", () => {
    let blanks = 0;
    for (let seed = 1; seed <= 1500; seed++) {
      const r = random(seed), pick = <X,>(xs: X[]) => xs[Math.floor(r() * xs.length)], n = pick([3, 4, 5]), wide = pick([95, 110, 120]), m = 4 + Math.floor(r() * 6), right = r() < 0.4;
      const cased = (t: string) => pick([t, t[0].toUpperCase() + t.slice(1), t.toUpperCase()]);
      // Every entry is its own word, so finding it again says which row and column it was printed in.
      const label = pick([(i: number) => cased(pick("abcd".split(""))) + (i + 10), (i: number) => cased("mill") + "-" + (i + 100), (i: number) => cased("site") + String.fromCharCode(97 + i)]);
      const rows = Array.from({ length: m }, (_, i) => Array.from({ length: n }, (_, c) => c ? r() < 0.25 ? "" : c % 2 ? cased("w") + `${i}x${c}` : `${i + 1}${c}.${i}` : label(i)));
      const page = ["Code", "Before", "After", "Later", "Notes"].slice(0, n).map((h, c) => line(h, 50 + c * wide, 720, 10, "bold")), small = pick([11, 12, 14]), big = small + pick([0, 6, 10, 14]);
      let y = 700, group = 1 + Math.floor(r() * 3);
      for (const row of rows) {
        row.forEach((t, c) => { if (t) page.push(line(t, 50 + c * wide + (right && c && c % 2 === 0 ? 30 - t.length * 5 : 0), y)); else blanks++; });
        y -= --group > 0 ? small : (group = 1 + Math.floor(r() * 3), big);
      }
      const byLine = [...page].sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4]);
      let doubt = false;
      const out = layoutPage(r() < 0.5 ? page : byLine, view, () => { doubt = true; }), lines = out.split("\n").map(l => l.split("\t"));
      for (const row of rows) {
        const at = lines.filter(l => row.some(t => t && l.join(" ").split(" ").includes(t)));
        expect(at, `${seed}: ${row} in\n${out}`).toHaveLength(1);
        // A row with one entry reads as a label. Any other has each entry in its own place, unless Lumen says to check it.
        if (row.filter(Boolean).length > 1 && at[0].length === n) expect(at[0], `${seed}: in\n${out}`).toEqual(row);
        else if (row.filter(Boolean).length > 1) expect(doubt, `${seed}: ${row} without places in\n${out}`).toBe(true);
      }
    }
    expect(blanks).toBeGreaterThan(2000);
  });
  it("prints the rows of the reported tables as they stand", () => {
    const set = (at: number[], ...rows: string[][]) => rows.flatMap((r, i) => r.flatMap((t, c) => t ? [line(t, 50 + c * 120, at[i], 10, i ? "body" : "bold")] : []));
    const cases = [["Case", "Before", "After"], ["a01", "10", "11"], ["a02", "", "12"], ["b01", "20", "21"], ["b02", "", "22"], ["c01", "30", "31"]];
    both(set([720, 708, 696, 684, 672, 660], ...cases), text => expect(text).toBe(cases.map(r => r.join("\t")).join("\n")));
    const mixed = [["Code", "Flag", "Rate"], ["A01", "Yes", "10"], ["b02", "off", ""], ["C01", "Yes", "15"], ["d02", "off", ""], ["E01", "Yes", "20"]];
    both(set([720, 696, 684, 664, 652, 624], ...mixed), text => expect(text.split("\n").filter(Boolean)).toEqual(mixed.map(r => r.join("\t"))));
    let told = 0;
    layoutPage(set([720, 696, 684, 664, 652, 624], ...mixed), view, () => told++);
    layoutPage(set([720, 708, 696, 684, 672, 660], ...cases), view, () => told++);
    expect(told).toBe(0); // Every row stands as printed, so there is nothing to warn about.
  });
  it("prints each line of a table under the column it stands in, and never as part of the line above", () => {
    const at = (xs: number[], ...rows: [number, ...(string | null)[]][]) => rows.flatMap(([y, ...cells]) => cells.flatMap((t, c) => t ? [line(t, xs[c], y)] : []));
    // Stored line by line, so the file doesn't say which lines are one entry.
    expect(layoutPage(at([50, 150, 250], [700, "Day", "Task", "Due"], [678, "Mon", "Cut", "1"], [666, null, "paper"], [644, "Tue", "File", "2"], [632, null, "sheets"], [610, "Wed", "Eat", "3"]), view))
      .toBe("Day\tTask\tDue\nMon\tCut\t1\n\tpaper\t\nTue\tFile\t2\n\tsheets\t\nWed\tEat\t3");
    // The last of two columns goes on below itself.
    expect(layoutPage(at([50, 150], [700, "Day", "Time"], [688, "Mon", "8"], [676, null, "AM"], [664, "Tue", "9"]), view)).toBe("Day\tTime\nMon\t8\n\tAM\nTue\t9");
  });
  it("keeps an entry whole where the file stores its lines together, and says to compare the page", () => {
    let told = 0;
    const text = layoutPage(set(tools.filter(r => r[1]), [50, 150, 300], { align: 0.5 }), view, () => told++);
    expect(text).toContain("Wide holes in\nthick boards of\nany wood");
    expect(text).not.toMatch(/Wide holes in\t|\tWide holes in/);
    expect(told).toBeGreaterThan(0);
  });
  it("leaves entries unplaced when a heading stands off its column or an entry bridges two", () => {
    for (const [name, page] of Object.entries({
      off: [line("Site", 50, 700), line("North", 150, 700), line("South", 330, 700), line("a", 50, 688), line("12", 150, 688), line("14", 250, 688), line("b", 50, 676), line("15", 250, 676)],
      bridge: [line("Site", 50, 700), line("North", 150, 700), line("South", 250, 700), line("a", 50, 688), line("closed for the whole winter", 150, 688), line("b", 50, 676), line("15", 250, 676), line("c", 50, 664), line("9", 150, 664), line("16", 250, 664)],
    })) {
      let told = 0;
      const text = layoutPage(page, view, () => told++);
      expect(told, name).toBeGreaterThan(0);
      expect(text, name).not.toMatch(/\t\t/);
    }
  });
  it("reads the cells of a tagged table from its marks, whatever holds the text, and leaves a page without marks alone", () => {
    const item = line("x", 50, 700), tree = { role: "Root", children: [{ role: "Table", children: [{ role: "TBody", children: [{ role: "TR", children: [{ role: "TD", children: [{ role: "P", children: [{ type: "content", id: "a" }] }] }] }] }] }, { role: "P", children: [{ type: "content", id: "b" }] }] };
    const out = markCells([{ type: "beginMarkedContentProps", id: "a" }, { type: "beginMarkedContent" }, item, { type: "endMarkedContent" }, { type: "endMarkedContent" }, { type: "beginMarkedContentProps", id: "b" }, item, { type: "endMarkedContent" }], tree);
    expect(out.map(i => "cell" in i && !!i.cell)).toEqual([false, false, true, false, false, false, false, false]);
    expect(markCells([item], null)).toEqual([item]);
  });
  it("keeps records apart when nothing shows that their lines wrap", () => {
    const rows = (at: number[], ...body: string[][]) => [["Code", "Flag", "Rate"], ...body].flatMap((r, i) => r.flatMap((t, c) => t ? [line(t, 50 + c * 120, at[i], 10, i ? "body" : "bold")] : []));
    const heights = [720, 696, 684, 664, 652, 624];
    const codes = rows(heights, ["a01", "yes", "10"], ["a02", "off", ""], ["b01", "yes", "15"], ["b02", "off", ""], ["c01", "yes", "20"]);
    const names = rows(heights, ["first site", "not open", "ten"], ["second site", "still shut", ""], ["third site", "not open", "nine"], ["fourth site", "still shut", ""], ["fifth site", "not open", "two"]);
    for (const [page, joined] of [[codes, /a01 a02|b01 b02|yes off/], [names, /first site second|open still/]] as const) both(page, text => {
      expect(text).not.toMatch(joined);
      expect(text.split("\n").filter(l => /^(?:[abc]\d\d|\w+ site)\b/.test(l))).toHaveLength(5);
    });
  });
  const random = (seed: number) => () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  it("keeps paired rows together when one side is set a little lower, however they open", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = random(seed), cased = (t: string) => r() < 0.5 ? t : t[0].toUpperCase() + t.slice(1), drop = 5 + Math.floor(r() * 3), n = 8 + Math.floor(r() * 6);
      const page = Array.from({ length: n }, (_, i) => [line(cased(`region number ${i} at the start of the year`), 45, 700 - 14 * i), line(cased(`value ${i} measured at the end of the year`), 330, 700 - drop - 14 * i)]).flat();
      expect(layoutPage(page, view).split(/[\n\t]/).filter(Boolean), String(seed)).toEqual(page.map(l => l.str));
    }
  });
  it("reads each column of sentences down, however many lines a sentence takes", () => {
    const left = ["All readings were above zero degrees.", "The first trial began in January.", "It ran for six weeks without a break.", "Nobody opened the northern gate."], right = ["All readings were below zero degrees.", "The second trial began in September.", "It stopped twice because of the storm.", "Two people opened the southern gate."];
    for (let seed = 1; seed <= 200; seed++) {
      const r = random(seed), drop = Math.floor(r() * 7), say = (from: string[]) => {
        if (seed % 2) return Array.from({ length: 12 }, () => from[Math.floor(r() * 4)]);
        const words = Array.from({ length: 30 }, () => from[Math.floor(r() * 4)]).join(" ").split(" "), lines = [""];
        for (const w of words) if ((lines.at(-1)! + " " + w).length > 44) lines.push(w); else lines.push([lines.pop(), w].filter(Boolean).join(" "));
        return lines.slice(0, 12);
      };
      const a = say(left), b = say(right), page = a.flatMap((t, i) => [line(t, 45, 700 - 14 * i), line(b[i], 330, 700 - drop - 14 * i)]);
      expect(layoutPage(page, view).split("\n").filter(Boolean), `${seed}`).toEqual([...a, ...b]);
    }
  });
  it("leaves two columns of prose as they were", () => {
    const prose = [["First of all", "In the end"], ["The mill was/built in spring/by two men.", "The mill was/sold in autumn/to a baker."], ["It ran well/for a year.", "It stood still/for a year."], ["Then it/stopped.", "Then it/burned."]];
    const down = (page: Item[]) => [...page].sort((a, b) => a.transform[4] - b.transform[4] || b.transform[5] - a.transform[5]);
    expect(layoutPage(down(set(prose, [50, 220])), view).split("\n").slice(1).join("\n")).not.toContain("\t");
  });
});

it("retains fractional line sizes, a zero width mark and offset columns", () => {
  const page = odd();
  const left = page.filter(l => l.transform[4] < 100), right = page.filter(l => l.transform[4] > 300);
  expect(layoutPage(page)).toBe([...left, ...right].map(l => l.str).join("\n").replace("the harbour opens 3", "\n* the harbour opens 3"));
});
