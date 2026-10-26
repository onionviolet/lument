import { useState } from "react";
import { id } from "./model";
import {
  ITEM_STATUSES,
  MENTAL_ACTIONS,
  NREMT_DOMAINS,
  RIGHTS,
  statusOf,
  validateMeta,
  type AuthorityRecord,
  type ChoiceItem,
  type ItemMeta,
} from "./assessment";

const clean = (m: ItemMeta): ItemMeta => {
  const out: any = { ...m };
  for (const k of Object.keys(out))
    if (out[k] === undefined || out[k] === "") delete out[k];
  return out;
};
// Review provenance distinguishes delegated source checks from learner confirmation.
export default function ItemMetaEditor({
  q,
  edit,
}: {
  q: ChoiceItem;
  edit: (meta: ItemMeta) => void;
}) {
  const m = q.meta || {};
  const status = statusOf(q);
  const [rec, setRec] = useState<AuthorityRecord>({
    id: "",
    kind: "instructor",
    title: "",
    date: "",
    note: "",
  });
  const [problem, setProblem] = useState("");
  const set = (patch: Partial<ItemMeta>) => {
    const next = clean({ ...m, ...patch });
    try {
      validateMeta(next);
      setProblem("");
      edit(next);
    } catch (e) {
      setProblem((e as Error).message);
    }
  };
  const audit = m.audit || {};
  const setAudit = (patch: Partial<NonNullable<ItemMeta["audit"]>>) =>
    set({ audit: clean({ ...audit, ...patch } as ItemMeta) as any });
  return (
    <details className="item-meta">
      <summary>
        Status, blueprint and audit · {status}
        {m.jurisdiction === "virginia" ? " · Virginia" : ""}
      </summary>
      {problem && (
        <p role="alert" className="error">
          {problem}
        </p>
      )}
      <fieldset className="panel">
        <legend>Status</legend>
        <p className="muted small">
          Draft items are never practiced or scored. A recorded source review can make
          agent-written questions ready. Verified needs learner confirmation and an authority record.
        </p>
        <label>
          Item status
          <select
            aria-label="Item status"
            value={status}
            onChange={(e) => set({ status: e.target.value as any })}
          >
            {ITEM_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        {m.audit?.sourceReview && <p className="muted small">Source checked by {m.audit.sourceReview.reviewer} on {m.audit.sourceReview.date}: {m.audit.sourceReview.basis}. This is not learner confirmation.</p>}
        {m.keyOrigin === "agent" && (
          <label className="check">
            <input
              type="checkbox"
              checked={false}
              onChange={() => set({ keyOrigin: "learner" })}
            />
            I checked this key against the cited passage (it was written by an
            agent)
          </label>
        )}
        {m.keyOrigin && m.keyOrigin !== "agent" && (
          <p className="muted small">Key confirmed by: {m.keyOrigin}.</p>
        )}
        <h4>Authority records</h4>
        {(m.authority || []).map((a) => (
          <p key={a.id}>
            {a.kind} · {a.title} · {a.date || "undated"}{" "}
            <button
              onClick={() =>
                set({
                  authority: (m.authority || []).filter((x) => x.id !== a.id),
                })
              }
            >
              Remove record
            </button>
          </p>
        ))}
        <div className="row wrap">
          <label>
            Record kind
            <select
              aria-label="Record kind"
              value={rec.kind}
              onChange={(e) => setRec({ ...rec, kind: e.target.value as any })}
            >
              <option value="instructor">Instructor key or correction</option>
              <option value="protocol">Protocol</option>
              <option value="primary-source">Primary source page</option>
              <option value="medical-director">Medical director</option>
            </select>
          </label>
          <label>
            Record title
            <input
              aria-label="Record title"
              value={rec.title}
              onChange={(e) => setRec({ ...rec, title: e.target.value })}
            />
          </label>
          <label>
            Record date (YYYY-MM-DD)
            <input
              aria-label="Record date"
              value={rec.date}
              onChange={(e) => setRec({ ...rec, date: e.target.value })}
            />
          </label>
          <button
            disabled={!rec.title.trim()}
            onClick={() => {
              set({
                authority: [...(m.authority || []), { ...rec, id: id() }],
              });
              setRec({ ...rec, title: "", date: "", note: "" });
            }}
          >
            Attach record
          </button>
        </div>
      </fieldset>
      <fieldset className="panel">
        <legend>Blueprint</legend>
        <label>
          Jurisdiction
          <select
            aria-label="Jurisdiction"
            value={m.jurisdiction || "national"}
            onChange={(e) => set({ jurisdiction: e.target.value as any })}
          >
            <option value="national">National</option>
            <option value="virginia">Virginia</option>
          </select>
        </label>
        <label>
          Target
          <select
            aria-label="Target"
            value={m.target || "both"}
            onChange={(e) => set({ target: e.target.value as any })}
          >
            <option value="nremt">NREMT</option>
            <option value="course-final">Course final</option>
            <option value="both">Both</option>
          </select>
        </label>
        <label>
          NREMT domain
          <select
            aria-label="NREMT domain"
            value={m.nremtDomain || ""}
            onChange={(e) =>
              set({ nremtDomain: (e.target.value || undefined) as any })
            }
          >
            <option value="">Not set</option>
            {NREMT_DOMAINS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={!!m.pediatric}
            onChange={(e) => set({ pediatric: e.target.checked })}
          />
          Pediatric
        </label>
        <label>
          AAOS chapter
          <input
            type="number"
            min="1"
            max="99"
            aria-label="AAOS chapter"
            value={m.aaosChapter ?? ""}
            onChange={(e) =>
              set({
                aaosChapter: e.target.value
                  ? Number(e.target.value)
                  : undefined,
              })
            }
          />
        </label>
        <label>
          AAOS pages
          <input
            aria-label="AAOS pages"
            value={m.aaosPages || ""}
            onChange={(e) => set({ aaosPages: e.target.value })}
          />
        </label>
        <label>
          Education Standards code
          <input
            aria-label="Education Standards code"
            value={m.eduStandard || ""}
            onChange={(e) => set({ eduStandard: e.target.value })}
          />
        </label>
        <label>
          NREMT job task
          <input
            aria-label="NREMT job task"
            value={m.nremtTask || ""}
            onChange={(e) => set({ nremtTask: e.target.value })}
          />
        </label>
        <label>
          Mental action
          <select
            aria-label="Mental action"
            value={m.mentalAction || ""}
            onChange={(e) => set({ mentalAction: e.target.value })}
          >
            <option value="">Not set</option>
            {MENTAL_ACTIONS.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        {m.jurisdiction === "virginia" && (
          <p className="warning">
            Virginia details are unverified placeholders until a dated OEMS or
            protocol record is attached. This item never counts toward NREMT
            coverage.
          </p>
        )}
      </fieldset>
      <fieldset className="panel">
        <legend>
          Audit (provenance, rights, currency, accuracy, conflict)
        </legend>
        {m.origin && (
          <p className="muted small">
            Imported from {m.origin.file} · {m.origin.label}
            {m.batchId ? ` · batch ${m.batchId}` : ""}
          </p>
        )}
        <label>
          Provenance: origin
          <input
            aria-label="Provenance origin"
            value={audit.provenance?.origin || ""}
            onChange={(e) =>
              setAudit({
                provenance: {
                  author: "",
                  retrieved: "",
                  edition: "",
                  ...audit.provenance,
                  origin: e.target.value,
                },
              })
            }
          />
        </label>
        <label>
          Provenance: author or publisher
          <input
            aria-label="Provenance author"
            value={audit.provenance?.author || ""}
            onChange={(e) =>
              setAudit({
                provenance: {
                  origin: "",
                  retrieved: "",
                  edition: "",
                  ...audit.provenance,
                  author: e.target.value,
                },
              })
            }
          />
        </label>
        <label>
          Provenance: edition or content date
          <input
            aria-label="Provenance edition"
            value={audit.provenance?.edition || ""}
            onChange={(e) =>
              setAudit({
                provenance: {
                  origin: "",
                  author: "",
                  retrieved: "",
                  ...audit.provenance,
                  edition: e.target.value,
                },
              })
            }
          />
        </label>
        <label>
          Rights
          <select
            aria-label="Rights"
            value={audit.rights || ""}
            onChange={(e) =>
              setAudit({ rights: (e.target.value || undefined) as any })
            }
          >
            <option value="">Not set</option>
            {RIGHTS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
        <label>
          Currency basis (blueprint, edition or protocol revision)
          <input
            aria-label="Currency basis"
            value={audit.currency?.basis || ""}
            onChange={(e) =>
              setAudit({
                currency: {
                  checked: "",
                  ...audit.currency,
                  basis: e.target.value,
                },
              })
            }
          />
        </label>
        <label>
          Accuracy
          <select
            aria-label="Accuracy"
            value={audit.accuracy || "unchecked"}
            onChange={(e) => setAudit({ accuracy: e.target.value as any })}
          >
            <option value="unchecked">Unchecked</option>
            <option value="agrees">
              Agrees with the cited page or protocol
            </option>
            <option value="conflicts">Conflicts</option>
          </select>
        </label>
        <label>
          Conflict summary
          <textarea
            aria-label="Conflict summary"
            value={audit.conflict?.summary || ""}
            onChange={(e) =>
              setAudit({
                conflict: {
                  sources: [],
                  ...audit.conflict,
                  summary: e.target.value,
                },
              })
            }
          />
        </label>
        <label>
          Conflicting sources (one per line)
          <textarea
            aria-label="Conflicting sources"
            value={(audit.conflict?.sources || []).join("\n")}
            onChange={(e) =>
              setAudit({
                conflict: {
                  summary: "",
                  ...audit.conflict,
                  sources: e.target.value ? e.target.value.split("\n") : [],
                },
              })
            }
          />
        </label>
        {audit.accuracy === "conflicts" && status !== "disputed" && (
          <p className="warning">
            A conflict normally means status disputed. Disputed items never
            enter scored runs.
          </p>
        )}
      </fieldset>
    </details>
  );
}
