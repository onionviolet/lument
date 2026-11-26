import { useMemo } from "react";
import type { Workspace } from "./model";
import { NREMT_DOMAINS, type DomainId } from "./assessment";
import { countsNremt, DOMAIN_LABEL, placedItems, pool } from "./emt";
import { matchesPracticeHistory, type PracticeHistory } from "./quiz-history";

export function emtReportSummary(w: Workspace) {
  const ready = pool(w, { nremtOnly: true, domains: NREMT_DOMAINS.map(d => d.id) });
  const currentIds = new Set(placedItems(w).filter(countsNremt).map(p => p.q.id));
  const attempts = (w.questionAttempts ?? []).filter(a => currentIds.has(a.snapshot.id));
  const topics = NREMT_DOMAINS.map(d => {
    const items = ready.filter(p => p.domain === d.id);
    return { domain: d.id, ready: items.length,
      missed: items.filter(p => matchesPracticeHistory(w, p.q, "missed")).length,
      untried: items.filter(p => matchesPracticeHistory(w, p.q, "new")).length };
  }).filter(topic => topic.ready > 0).sort((a, b) => b.missed - a.missed || b.untried - a.untried || b.ready - a.ready);
  return { ready: ready.length, topics, attempts: attempts.length,
    correct: attempts.filter(a => a.correct).length,
    seen: new Set(attempts.map(a => a.snapshot.id)).size,
    sittings: new Set(attempts.map(a => a.runId)).size };
}

export default function EMTReportLead({ w, kind, choose, manage }: {
  w: Workspace; kind: "coverage" | "evidence";
  choose: (domain: "all" | DomainId, history: PracticeHistory) => void;
  manage: () => void;
}) {
  const record = useMemo(() => emtReportSummary(w), [w]);
  const topic = record.topics[0];
  if (!record.ready) return <div>
    <h2>Prepare your EMT questions</h2>
    <p>No reviewed questions with a usable NREMT domain are ready to select yet. Review question keys and domain labels, or add questions from a saved source.</p>
    <button className="primary" onClick={manage}>Create or review EMT questions</button>
    <p className="muted">Draft, disputed and retired questions stay out of practice. Detailed library counts remain available below.</p>
  </div>;
  if (kind === "coverage") return <div>
    <h2>{record.ready} reviewed NREMT questions ready</h2>
    <p>You can choose questions in {record.topics.length} of {NREMT_DOMAINS.length} domains. These library counts describe available questions, not objective coverage or exam readiness.</p>
    {record.topics.length < NREMT_DOMAINS.length && <p className="muted">{NREMT_DOMAINS.length - record.topics.length} domains have no reviewed questions ready to select. Add or review questions to expand your choices.</p>}
    <div className="row wrap">
      <button className="primary" onClick={() => choose(topic.domain, "any")}>Choose {DOMAIN_LABEL[topic.domain]} questions</button>
      <button onClick={manage}>Review question library</button>
    </div>
  </div>;
  if (!record.attempts) return <div>
    <h2>Try your first EMT questions</h2>
    <p>{record.ready} reviewed NREMT questions are ready. Choose a short quiz and check your answers to start seeing your own results here.</p>
    <button className="primary" onClick={() => choose("all", "any")}>Choose reviewed EMT questions</button>
    <p className="muted">Results count checked responses. Written answers awaiting rubric marking are not scored yet.</p>
  </div>;
  return <div>
    <h2>Your EMT practice so far</h2>
    <p><strong>{record.correct} of {record.attempts} checked responses correct</strong> across {record.seen} distinct question{record.seen === 1 ? "" : "s"} and {record.sittings} quiz session{record.sittings === 1 ? "" : "s"}.</p>
    <p className="muted">Recorded attempts on questions in your current NREMT library. Repeated and assisted responses are included; these counts are not a readiness or pass prediction.</p>
    <h3>Next available topic: {DOMAIN_LABEL[topic.domain]}</h3>
    <p>{topic.missed ? `${topic.missed} reviewed question${topic.missed === 1 ? " was" : "s were"} missed on the latest matching answer.` : `${topic.untried} of ${topic.ready} reviewed questions in this topic have not been tried yet.`}</p>
    <button className="primary" onClick={() => choose(topic.domain, topic.missed ? "missed" : "any")}>Choose {DOMAIN_LABEL[topic.domain]} questions</button>
  </div>;
}
