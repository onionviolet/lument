import { useEffect, useState } from "react";
import { convert } from "pinyin-pro";
import dictionaryUrl from "./data/cedict.txt.gz?url";

export type ChineseDictionary = Map<string, string[]>;

// Preserve alternate readings and senses. This is dictionary lookup, not translation.
export function parseCedict(text: string): ChineseDictionary {
  const words: ChineseDictionary = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("#")) continue;
    const match = line.match(/^(\S+) (\S+) \[([^\]]+)\] \/(.+)\/$/);
    if (!match) continue;
    const entry = `[${match[3]}] ${match[4].split("/").join("; ")}`;
    for (const word of new Set([match[1], match[2]])) {
      const entries = words.get(word) || [];
      if (!entries.includes(entry)) entries.push(entry);
      words.set(word, entries);
    }
  }
  return words;
}

// fit 2: same reading as the sentence. fit 1: same syllables with another tone
// (tone sandhi, neutral tone). fit 0: a different reading of the same characters.
export type ChineseSense = { reading: string; text: string; fit: 0 | 1 | 2 };

const compact = (value: string) => value.replace(/\s+/g, "").toLowerCase();
const toneless = (value: string) => compact(value.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
const minorSense = /^(surname |variant of |old variant of |used in |see |abbr\. for )/;

// Accepts a dictionary line ("[hang2] row; profession") or an authored meaning.
export function chineseSense(line: string, reading: string): ChineseSense {
  const match = line.match(/^\[([^\]]+)\] ([\s\S]*)$/);
  if (!match) return { reading: "", text: line, fit: 2 };
  const marked = convert(match[1].replace(/u:/g, "ü").replace(/5/g, ""), { format: "numToSymbol" });
  const fit = compact(marked) === compact(reading) ? 2 : toneless(marked) === toneless(reading) ? 1 : 0;
  return { reading: marked, text: match[2], fit };
}

// Senses for the reading used in the sentence come first; surnames and variants go last within a tier.
export function rankSenses(entries: string[], reading: string) {
  const score = (line: string) => {
    const sense = chineseSense(line, reading);
    return sense.fit * 2 + (minorSense.test(sense.text) ? 0 : 1);
  };
  return entries
    .map((line, index) => ({ line, index, score: score(line) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ line }) => line);
}

// Fetch may transparently decode Content-Encoding: gzip. Inspect the bytes,
// since a static host can also serve the same gzip asset without that header.
export async function readChineseDictionaryResponse(response: Response) {
  if (!response.ok) throw new Error("Dictionary file unavailable");
  const bytes = new Uint8Array(await response.arrayBuffer());
  const text = bytes[0] === 0x1f && bytes[1] === 0x8b
    ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text()
    : new TextDecoder().decode(bytes);
  const dictionary = parseCedict(text);
  if (!dictionary.size) throw new Error("Dictionary contains no entries");
  return dictionary;
}

let request: Promise<ChineseDictionary> | undefined;
export function loadChineseDictionary() {
  return request ||= fetch(dictionaryUrl).then(readChineseDictionaryResponse);
}

export function useChineseDictionary(enabled: boolean) {
  const [dictionary, setDictionary] = useState<ChineseDictionary>();
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    loadChineseDictionary().then((value) => { if (live) setDictionary(value); }, () => {
      // Pronunciation and explicit annotations remain available when lookup fails.
    });
    return () => { live = false; };
  }, [enabled]);
  return enabled ? dictionary : undefined;
}
