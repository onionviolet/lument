import { createElement } from "react";
import { reviewFingerprint, statusOf, type ChoiceItem } from "./assessment";

export const isAgentChecked = (q: ChoiceItem) => q.meta?.keyOrigin === "agent" && statusOf(q) === "reviewed";
export const agentCheckedCount = (items: ChoiceItem[]) => items.filter(isAgentChecked).length;

// A run keeps a snapshot. A key confirmed since then, on the same question, drops the label.
export const stillAgentChecked = (snapshot: ChoiceItem, live?: ChoiceItem) =>
  isAgentChecked(snapshot) && !(live?.meta?.keyOrigin && live.meta.keyOrigin !== "agent" &&
    reviewFingerprint(live) === reviewFingerprint(snapshot));

export const AgentCheckedBadge = () => createElement("span", {
  className: "badge",
  "data-tip": "An AI checked this answer against its source. You have not confirmed it.",
}, "AI-checked");
