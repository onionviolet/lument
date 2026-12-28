import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { parseCedict } from "../chinese-dictionary";
import { blank } from "../model";
import { changeCards, newBoard } from "./model";
import { asWord, notesIn, withWords, wordAt, wordSetOf } from "./words";

const dictionary = parseCedict(gunzipSync(readFileSync("src/data/cedict.txt.gz")).toString("utf8"));
const at = (text: string, word: string, more = 0) => wordAt(text, text.indexOf(word) + more, dictionary, notesIn(text))!;

describe("the word under the pointer", () => {
  it("takes the longest word, wherever in it the pointer is", () => {
    expect(at("他在火车站等我。", "火").text).toBe("火车站");
    expect(at("他在火车站等我。", "站").text).toBe("火车站");
  });
  it("reads a character the way this sentence does", () => {
    expect(at("他还没来。", "还").reading).toBe("hái");
    expect(at("请把书还给我。", "还").reading).toMatch(/^huán/);
    expect(at("我去银行。", "行").reading.replace(/\s/g, "")).toBe("yínháng");
  });
  it("puts a lesson's own note before the dictionary, and says which it was", () => {
    expect(at("我们八点{{才|cái|only then}}到。", "才")).toMatchObject({ text: "才", reading: "cái", from: "lesson", senses: [{ text: "only then" }] });
    expect(at("我们八点才到。", "才").from).toBe("dictionary");
  });
  it("shows what each character means on its own, and nothing for other writing", () => {
    expect(at("火车来了。", "火").parts.map((p) => p.text)).toEqual(["火", "车"]);
    expect(wordAt("train 火车", 1, dictionary)).toBeUndefined();
  });
});
describe("word cards as a Lumen set", () => {
  it("follows the board and keeps each card's history when nothing about it changed", () => {
    const word = asWord(at("他在火车站等我。", "火"));
    expect(word).toMatchObject({ text: "火车站", sentence: "他在火车站等我。" });
    expect(word.meaning).toMatch(/station/);
    const one = changeCards(newBoard("Trains", "maca"), [{ id: "k", kind: "word", set: { place: { x: 0, y: 0, w: 200, h: 0 }, word } }], "maca");
    const w = withWords(blank(), one);
    expect(w.sets.find((s) => s.id === wordSetOf(one.id))).toMatchObject({ title: "Words from Trains", cards: [{ id: "k", term: "火车站", revision: 1 }] });
    expect(withWords(w, one)).toBe(w);
    const fixed = withWords(w, changeCards(one, [{ id: "k", set: { word: { ...word, meaning: "railway station" } } }], "maca"));
    expect(fixed.sets.at(-1)!.cards[0].revision).toBe(2);
    expect(withWords(fixed, changeCards(one, [{ id: "k", set: { gone: true } }], "maca")).sets.at(-1)).toMatchObject({ archived: true, cards: [{ id: "k" }] });
  });
});
