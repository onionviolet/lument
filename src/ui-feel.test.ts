// Guards for docs/UI-FEEL-RULES.md. Each check names the rule it protects, so a
// failure says what to do instead.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The frame and the board are drawn with the same tokens, so they are held to the same rules. Lines are counted from the start of style.css.
const css = ["style.css", "frame/frame.css", "board/board.css"].map((f) => readFileSync("src/" + f, "utf8")).join("\n");
const views = ["", "frame/", "board/"].flatMap((dir) => readdirSync("src/" + dir)
  .filter((f) => f.endsWith(".tsx") && !f.includes(".test."))
  .map((f) => ({ file: dir + f, text: readFileSync("src/" + dir + f, "utf8") })));
const where = (text: string, index: number) => text.slice(0, index).split("\n").length;

describe("UI feel rules", () => {
  it("R1: corners use the three radius tokens", () => {
    const stray = [...css.matchAll(/border-radius: (\d+)px;/g)]
      .filter((m) => Number(m[1]) > 4 && Number(m[1]) < 20)
      .map((m) => `style.css:${where(css, m.index!)} ${m[0]} (use var(--r-s), var(--r-m) or var(--r-l))`);
    expect(stray).toEqual([]);
  });
  it("R1: rem, em and per-corner radii use the tokens too", () => {
    const px = (v: string) => { const m = /^([\d.]+)(px|r?em)$/.exec(v); return m ? Number(m[1]) * (m[2] === "px" ? 1 : 16) : NaN; };
    const stray = [...css.matchAll(/border-radius: ([^;}]+)/g)]
      .filter((m) => m[1].trim().split(/\s+/).some((v) => { const n = px(v); return n > 4 && n < 20; }))
      .map((m) => `style.css:${where(css, m.index!)} ${m[0].trim()} (use var(--r-s), var(--r-m) or var(--r-l))`);
    expect(stray).toEqual([]);
  });
  it("R4: no all-caps text", () => {
    expect([...css.matchAll(/text-transform:\s*uppercase/g)].map((m) => `style.css:${where(css, m.index!)}`)).toEqual([]);
  });
  it("shell text is at least 11px (px, and rem or em computed at 16px)", () => {
    // Decorative glyph markers, not text a learner reads. Keep this list narrow.
    const allowed = [/^\.chinese-word\[data-unsure\]::after\b/];
    const px = (v: string, u: string) => Number(v) * (u === "px" ? 1 : 16);
    const small: string[] = [];
    for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = rule[1].trim().split("\n").at(-1)!.trim();
      if (allowed.some((a) => a.test(selector))) continue;
      for (const d of rule[2].matchAll(/font(?:-size)?:\s*([^;]*)/g)) {
        const m = /(?:^|\s)(\d*\.?\d+)(px|rem|em)(?=\s*(?:\/|;|$)|\s*$)/.exec(d[1].replace(/\/.*$/, "")) ?? /^(\d*\.?\d+)(px|rem|em)$/.exec(d[1].trim());
        if (m && px(m[1], m[2]) < 11) small.push(`style.css:${where(css, rule.index!)} ${selector} ${d[0].trim()} (use 11px or more)`);
      }
    }
    expect(small).toEqual([]);
  });
  it("every custom property used in style.css is defined", () => {
    // Defined in CSS, or set inline by a component (a "--name" style key).
    const defined = new Set([
      ...[...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]),
      ...views.flatMap(({ text }) => [...text.matchAll(/"(--[\w-]+)"/g)].map((m) => m[1])),
    ]);
    const used = [...css.matchAll(/var\((--[\w-]+)\s*\)/g)].map((m) => m[1]);
    expect([...new Set(used.filter((u) => !defined.has(u)))]).toEqual([]);
  });

  it("R2: motion uses the shared tokens and never `transition: all`", () => {
    expect(css).not.toMatch(/transition:\s*all\b/);
    for (const token of ["--ease:", "--fast:", "--base:"]) expect(css).toContain(token);
    // Every control answers a press.
    expect(css).toMatch(/button:not\(:disabled\):active[^{]*\{\s*scale:/);
    expect(css).toContain("prefers-reduced-motion: reduce");
  });

  it("R2: every :hover rule sits inside @media (hover: hover), so phones keep no stuck hover", () => {
    const stray: string[] = [];
    for (const f of [...readdirSync("src"), "frame/frame.css", "board/board.css"].filter((n) => n.endsWith(".css"))) {
      const text = readFileSync("src/" + f, "utf8").replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
      const stack: { sel: string; start: number }[] = [];
      let from = 0;
      for (let i = 0; i < text.length; i++) {
        if (text[i] === "{") { stack.push({ sel: text.slice(from, i).trim(), start: from }); from = i + 1; }
        else if (text[i] === "}") {
          const rule = stack.pop()!;
          if (!rule.sel.startsWith("@") && /:hover/.test(rule.sel.replace(/:not\(:hover\)/g, "")) && !stack.some((p) => /hover:\s*hover/.test(p.sel))) {
            stray.push(`${f}:${where(text, text.indexOf(rule.sel, rule.start))} ${rule.sel.replace(/\s+/g, " ")} (wrap in @media (hover: hover); keep :focus-visible outside)`);
          }
          from = i + 1;
        } else if (text[i] === ";" && stack.length === 0) from = i + 1;
      }
    }
    expect(stray).toEqual([]);
  });

  it("R3: no browser tooltips; use data-tip", () => {
    const native = views.flatMap(({ file, text }) =>
      [...text.matchAll(/(?<![\w-])title=/g)]
        .filter((m) => {
          const tag = [...text.slice(0, m.index).matchAll(/<([A-Za-z][\w.]*)/g)].at(-1)?.[1] ?? "";
          // Components take a title prop; an iframe needs one for its accessible name.
          return /^[a-z]/.test(tag) && tag !== "iframe" && tag !== "svg";
        })
        .map((m) => `${file}:${where(text, m.index!)} title= on a page element (use data-tip)`),
    );
    expect(native).toEqual([]);
  });

  it("R4: no all-caps slogans in the interface", () => {
    const shout = /(?:>\s*|")([A-Z][A-Z]+(?:[ ,·&]+[A-Z]{2,})+)(?:\s*<|")/g;
    const found = views.flatMap(({ file, text }) =>
      [...text.matchAll(shout)].map((m) => `${file}:${where(text, m.index!)} "${m[1]}"`),
    );
    expect(found).toEqual([]);
  });

  it("R5: the frame, the board and file study take every color from the tokens", () => {
    const stray = ["frame/frame.css", "board/board.css", "rehearsal/rehearsal.css", "rehearsal/choice.css"].flatMap((f) => {
      const text = readFileSync("src/" + f, "utf8");
      // Shadows and the shade behind a dialog are black in both looks. The pens keep their ink.
      return [...text.matchAll(/^.*#[0-9a-f]{3,8}\b.*$/gim)].filter((m) => !/--ink-/.test(m[0]) && m[0].replace(/#0{6}[0-9a-f]{2}\b/gi, "").match(/#[0-9a-f]{3,8}\b/i)).map((m) => `${f}:${where(text, m.index!)} ${m[0].trim()}`);
    });
    expect(stray).toEqual([]);
    const named = ["style.css", "frame/frame.css", "board/board.css", "rehearsal/rehearsal.css", "rehearsal/choice.css"].flatMap((f) => {
      // A color by name misses the dark look the same way. Paper is white, printed or in a PDF.
      const text = readFileSync("src/" + f, "utf8").replace(/@media print \{[\s\S]*?\n\}|\/\*[\s\S]*?\*\/|\.pdf-original canvas[^}]*\}/g, (m) => m.replace(/[^\n]/g, " "));
      return [...text.matchAll(/^.*:[^;]*\b(?:white|black)\b(?!-).*$/gim)].filter((m) => !/--ink-|mask-image/.test(m[0])).map((m) => `${f}:${where(text, m.index!)} ${m[0].trim()}`);
    });
    expect(named).toEqual([]);
  });
  it("R5: words can be read on everything they lie on, in both looks", () => {
    const block = (start: string) => Object.fromEntries([...css.slice(css.indexOf(start), css.indexOf("}", css.indexOf(start))).matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]));
    const light = block(":root {\n  /* Lumen's own look."), dark = { ...light, ...block('[data-theme="dark"] {\n  --bg: #1a1a1a') };
    const shine = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (a: string, b: string) => { const [x, y] = [shine(a), shine(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    for (const look of [light, dark]) {
      for (const under of ["--bg", "--chrome", "--surface", "--soft"]) { expect(ratio(look["--text"], look[under]), under).toBeGreaterThan(10); expect(ratio(look["--muted"], look[under]), under).toBeGreaterThan(4.5); }
      expect(ratio(look["--hl-ink"], look["--hl"])).toBeGreaterThan(7);
      expect(ratio(look["--on-go"], look["--go"])).toBeGreaterThan(7);
      expect(ratio(look["--hl-line"], look["--surface"])).toBeGreaterThan(3);
    }
  });
});
