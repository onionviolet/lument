import { useEffect, useState } from "react";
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
