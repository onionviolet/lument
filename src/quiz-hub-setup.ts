import { NREMT_DOMAINS } from "./assessment";
import { MOCK_MAX, MOCK_MIN } from "./emt";
import type { Workspace } from "./model";
import type { PracticeHistory } from "./quiz-history";

export const QUIZ_HUB_SETUP_KEY = "lumen.quiz-hub-setup.v1";
export type QuizHubSetup = {
  // "course" (no exam profile), "emt" (the EMT preset) or a saved profile ID.
  target: string;
  tab: "start" | "coverage" | "items" | "evidence";
  chapter: number;
  domain: string;
  count: number;
  mode: "practice" | "test";
  minutes: number;
  weighting: "blueprint" | "format-mix" | "even";
  history: PracticeHistory;
  starredOnly: boolean;
  forward: boolean;
  mockCount: number;
};
const defaults = (): QuizHubSetup => ({ target: "course", tab: "start", chapter: 1,
  domain: "all", count: 10, mode: "practice", minutes: 0, weighting: "blueprint",
  history: "any", starredOnly: false, forward: false, mockCount: MOCK_MAX });
const bounded = (value: unknown, low: number, high: number, fallback: number, integer = true) =>
  typeof value === "number" && Number.isFinite(value) && (!integer || Number.isInteger(value)) && value >= low && value <= high ? value : fallback;

export function readQuizHubSetup(w: Workspace, storage?: Pick<Storage, "getItem">): QuizHubSetup {
  const fallback = defaults();
  try {
    const raw = (storage ?? sessionStorage).getItem(QUIZ_HUB_SETUP_KEY);
    if (!raw || raw.length > 8192) return fallback;
    const prior = JSON.parse(raw);
    if (!prior || typeof prior !== "object" || Array.isArray(prior) || (prior.version !== undefined && prior.version !== 1)) return fallback;
    const validDomain = prior.domain === "all" || prior.domain === "virginia" || NREMT_DOMAINS.some(d => d.id === prior.domain) ||
      (typeof prior.domain === "string" && prior.domain.startsWith("collection:") && !!prior.domain.slice(11).trim());
    return {
      target: prior.target === "emt" || (typeof prior.target === "string" && (w.examProfiles || []).some((p) => !p.preset && p.id === prior.target)) ? prior.target : "course",
      tab: ["start", "coverage", "items", "evidence"].includes(prior.tab) ? prior.tab : "start",
      chapter: bounded(prior.chapter, 1, 41, 1),
      domain: validDomain ? prior.domain : "all",
      count: bounded(prior.count, 1, 200, 10),
      mode: prior.mode === "test" ? "test" : "practice",
      minutes: bounded(prior.minutes, 0, 600, 0, false),
      weighting: ["blueprint", "format-mix", "even"].includes(prior.weighting) ? prior.weighting : "blueprint",
      history: ["any", "new", "seen", "missed", "correct"].includes(prior.history) ? prior.history : "any",
      starredOnly: prior.starredOnly === true,
      forward: prior.forward === true,
      mockCount: bounded(prior.mockCount, MOCK_MIN, MOCK_MAX, MOCK_MAX),
    };
  } catch { return fallback; }
}
export function writeQuizHubSetup(setup: QuizHubSetup, storage?: Pick<Storage, "setItem">) {
  try {
    const body = JSON.stringify({ version: 1, ...setup });
    if (body.length <= 8192) (storage ?? sessionStorage).setItem(QUIZ_HUB_SETUP_KEY, body);
  } catch { /* The current setup remains usable without tab storage. */ }
}
