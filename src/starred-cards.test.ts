import { describe, expect, it } from "vitest";
import { addStarredSet, starredEntries } from "./starred-cards";
import { newSet } from "./model";

describe("starred reader words", () => {
  it("prefers the lesson gloss, then the note, then the dictionary", () => {
    const help = new Map([["处理", { reading: "chǔlǐ", meaning: "handle", examples: [] }]]);
    const dictionary = new Map([["精英", ["[jing1 ying1] elite; cream of society"]]]);
    const entries = starredEntries(["处理", "心虚", "精英"], "{{心虚|xīnxū|guilty conscience}}", help, dictionary);
    expect(entries).toEqual([
      { term: "处理", definition: "chǔlǐ · handle" },
      { term: "心虚", definition: "xīnxū · guilty conscience" },
      { term: "精英", definition: "jīng yīng · elite; cream of society" },
    ]);
  });

  it("adds only new words to the set with the same title", () => {
    const first = addStarredSet([], "Starred · L19", [{ term: "处理", definition: "chǔlǐ · handle" }]);
    expect(first.added).toBe(1);
    const second = addStarredSet([...first.sets, newSet("Other")], "Starred · L19", [
      { term: "处理", definition: "chǔlǐ · handle" }, { term: "严厉", definition: "yánlì · stern" },
    ]);
    expect(second.added).toBe(1);
    expect(second.sets).toHaveLength(2);
    expect(second.set.cards.map((card) => card.term)).toEqual(["处理", "严厉"]);
  });
});
