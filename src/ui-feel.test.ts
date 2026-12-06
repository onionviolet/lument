// Guards for docs/UI-FEEL-RULES.md. Each check names the rule it protects, so a
// failure says what to do instead.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/style.css", "utf8");
const views = readdirSync("src")
  .filter((f) => f.endsWith(".tsx") && !f.includes(".test."))
  .map((f) => ({ file: f, text: readFileSync("src/" + f, "utf8") }));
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
    for (const f of readdirSync("src").filter((n) => n.endsWith(".css"))) {
      const text = readFileSync("src/" + f, "utf8").replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
      const stack: { sel: string; start: number }[] = [];
      let from = 0;
      for (let i = 0; i < text.length; i++) {
        if (text[i] === "{") { stack.push({ sel: text.slice(from, i).trim(), start: from }); from = i + 1; }
        else if (text[i] === "}") {
          const rule = stack.pop()!;
          if (!rule.sel.startsWith("@") && /:hover/.test(rule.sel) && !stack.some((p) => /hover:\s*hover/.test(p.sel))) {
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
});
