import { useRef, useState } from "react";
// Short, source-linked orientation definitions. This is deliberately a small
// reviewed vocabulary, not a general medical dictionary or clinical protocol.
export const medicalTerms = [
  { term: "hemorrhage", definition: "Bleeding, often used for excessive bleeding.", url: "https://medlineplus.gov/ency/article/002373.htm" },
  { term: "cyanosis", definition: "A bluish color of the skin or mucous membranes, often associated with low blood oxygen.", url: "https://medlineplus.gov/ency/article/003215.htm" },
  { term: "dyspnea", definition: "Shortness of breath.", url: "https://medlineplus.gov/ency/patientinstructions/000471.htm" },
  { term: "hypoxemia", definition: "A lower than normal oxygen level in the blood.", url: "https://magazine.medlineplus.gov/pdf/Volume_18_Issue_1-508C.pdf" },
  { term: "hypoxia", definition: "Insufficient oxygen at the tissue level.", url: "https://magazine.medlineplus.gov/pdf/Volume_18_Issue_1-508C.pdf" },
  { term: "tachycardia", definition: "A faster than normal heart rate; normal rates vary with age and circumstances.", url: "https://medlineplus.gov/ency/article/007855.htm" },
  { term: "bradycardia", definition: "A slower than normal heart rate; normal rates vary with age and circumstances.", url: "https://medlineplus.gov/arrhythmia.html" },
  { term: "arrhythmia", definition: "A problem with the rate or rhythm of the heartbeat.", url: "https://medlineplus.gov/arrhythmia.html" },
  { term: "hypoglycemia", definition: "Low blood glucose (blood sugar).", url: "https://medlineplus.gov/ency/article/000386.htm" },
  { term: "hyperglycemia", definition: "High blood glucose (blood sugar).", url: "https://medlineplus.gov/ency/patientinstructions/000332.htm" },
  { term: "anaphylaxis", definition: "A severe, potentially life-threatening allergic reaction.", url: "https://medlineplus.gov/ency/article/000844.htm" },
  { term: "pneumothorax", definition: "Air in the space around a lung, which can cause the lung to collapse partially or completely.", url: "https://medlineplus.gov/ency/article/000087.htm" },
  { term: "syncope", definition: "Fainting: a brief loss of consciousness caused by reduced blood flow to the brain.", url: "https://medlineplus.gov/ency/article/003092.htm" },
  { term: "hypotension", definition: "Low blood pressure.", url: "https://medlineplus.gov/ency/article/007855.htm" },
  { term: "edema", definition: "Swelling caused by fluid in the body's tissues.", url: "https://medlineplus.gov/edema.html" },
  { term: "pallor", definition: "An unusual loss of normal color in the skin or mucous membranes.", url: "https://medlineplus.gov/ency/article/003244.htm" },
  { term: "apnea", definition: "A pause or stop in breathing.", url: "https://medlineplus.gov/ency/article/003069.htm" },
  { term: "epistaxis", definition: "A nosebleed.", url: "https://medlineplus.gov/ency/article/003106.htm" },
  { term: "seizure", definition: "A change in behavior or physical activity associated with abnormal electrical activity in the brain.", url: "https://medlineplus.gov/ency/article/003200.htm" },
  { term: "aspiration", definition: "Breathing material such as food, fluid or vomit into the airway or lungs.", url: "https://medlineplus.gov/ency/article/000121.htm" },
  { term: "shock", definition: "A life-threatening condition in which blood flow is insufficient to meet the body's needs.", url: "https://medlineplus.gov/ency/article/000039.htm" },
];
export interface TermEntry { term: string; definition: string; url?: string; sourceId?: string; sourceTitle?: string; revision?: string; page?: number }
export function termsIn(text: string, entries: TermEntry[] = medicalTerms) {
  const haystack = text.toLocaleLowerCase();
  return entries.filter(({ term }) => {
    const needle = term.toLocaleLowerCase();
    let at = haystack.indexOf(needle);
    while (at >= 0) {
      const word = /[\p{L}\p{N}_]/u;
      const before = at ? haystack[at - 1] : "";
      const after = haystack[at + needle.length] || "";
      if ((!before || !word.test(before)) && (!after || !word.test(after))) return true;
      at = haystack.indexOf(needle, at + 1);
    }
    return false;
  });
}
export default function MedicalTerms({ text, onOpen, entries = medicalTerms, openSource }: { text: string; onOpen: (term: string) => void; entries?: TermEntry[]; openSource?: (id: string, revision?: string, page?: number) => void }) {
  const [active, setActive] = useState("");
  const disclosure = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const terms = termsIn(text, entries);
  if (!terms.length) return null;
  function open(term: string) { setActive(term); onOpen(term); }
  return <aside className="medical-terms" aria-label="Term help" onKeyDown={event => {
    if (event.key !== "Escape") return;
    event.preventDefault(); event.stopPropagation();
    if (active) {
      trigger.current?.focus();
      setActive("");
    } else if (disclosure.current) {
      disclosure.current.open = false;
      disclosure.current.querySelector("summary")?.focus();
    }
  }}>
    <details ref={disclosure} onToggle={event => { if (!event.currentTarget.open) setActive(""); }}>
    <summary>Term help (definitions count as assistance)</summary>
    <p>Opening this group does not count as help. Hover, focus or tap a term to open its definition and record assistance.</p>
    {terms.map((entry) => <span className="medical-term" key={entry.term} onMouseEnter={(event) => { trigger.current = event.currentTarget.querySelector("button"); open(entry.term); }} onMouseLeave={(e) => { if (!e.currentTarget.contains(document.activeElement)) setActive(""); }}>
      <button type="button" aria-expanded={active === entry.term} onFocus={(event) => { trigger.current = event.currentTarget; open(entry.term); }} onClick={() => open(entry.term)}>{entry.term}</button>
      {active === entry.term && <span className="medical-definition">{entry.definition}{" "}
        {entry.url && <a href={entry.url} target="_blank" rel="noreferrer">Source: MedlinePlus</a>}
        {entry.sourceId && openSource && <button type="button" onClick={() => openSource(entry.sourceId!, entry.revision, entry.page)}>Source: {entry.sourceTitle}</button>}{" "}
        <button type="button" aria-label={`Close ${entry.term} definition`} onClick={() => setActive("")}>Close</button></span>}
    </span>)}
    </details>
  </aside>;
}
