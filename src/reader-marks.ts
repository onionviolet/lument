import { useSyncExternalStore } from "react";

// Words the learner marked "not sure" in a reader. Per device, kept by the word's text so a
// mark follows the word into every lesson. Not part of backups.
const marksKey = "lumen.reader.unsure";
const listeners = new Set<() => void>();
let marks: ReadonlySet<string> = load();

function load(): ReadonlySet<string> {
  try {
    const saved = JSON.parse(localStorage.getItem(marksKey) || "[]");
    return new Set(Array.isArray(saved) ? saved.filter((word) => typeof word === "string") : []);
  } catch {
    return new Set();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function toggleUnsure(word: string) {
  const next = new Set(marks);
  if (!next.delete(word)) next.add(word);
  marks = next;
  try {
    localStorage.setItem(marksKey, JSON.stringify([...next]));
  } catch {
    // The mark still applies for this session.
  }
  listeners.forEach((listener) => listener());
}

export function useUnsureWords() {
  return useSyncExternalStore(subscribe, () => marks, () => marks);
}

// Speech uses the system's Chinese voices. The choice is per device.
export const speechRates = [
  { label: "Slow", value: 0.65 },
  { label: "Normal", value: 0.95 },
];
const voiceKey = "lumen.reader.voice";
const rateKey = "lumen.reader.rate";

export function speechSettings() {
  const rate = Number(localStorage.getItem(rateKey));
  return {
    voice: localStorage.getItem(voiceKey) || "",
    rate: speechRates.some((option) => option.value === rate) ? rate : speechRates[1].value,
  };
}

export function saveSpeechSettings(voice: string, rate: number) {
  localStorage.setItem(voiceKey, voice);
  localStorage.setItem(rateKey, String(rate));
}

export function chineseVoices() {
  if (!("speechSynthesis" in window)) return [];
  return speechSynthesis.getVoices().filter((voice) => /^(zh|cmn)/i.test(voice.lang));
}

export function speakChinese(text: string) {
  if (!("speechSynthesis" in window)) return false;
  const { voice, rate } = speechSettings();
  const voices = chineseVoices();
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "zh-CN";
  utterance.rate = rate;
  const chosen = voices.find((option) => option.voiceURI === voice) ??
    voices.find((option) => /zh[-_]CN/i.test(option.lang)) ?? voices[0];
  if (chosen) utterance.voice = chosen;
  speechSynthesis.speak(utterance);
  return true;
}
