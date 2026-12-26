import QuestionFields from "./QuestionFields";
import type { AIArtifact } from "./model";
import { parseDraft } from "./ai";
import { Rich } from "./ui";

export default function StructuredDraftEditor({
  artifact,
  edit,
}: {
  artifact: AIArtifact;
  edit: (body: string) => void;
}) {
  if (artifact.action === "assessment") {
    try {
      const value = JSON.parse(artifact.body);
      if (!Array.isArray(value.items))
        throw new Error("Missing question items.");
      return (
        <section className="panel">
          <h3>Review proposed question collection</h3>
          <label>
            Proposed title
            <input
              value={value.title}
              onChange={(e) =>
                edit(
                  JSON.stringify({ ...value, title: e.target.value }, null, 2),
                )
              }
            />
          </label>
          {value.items.map((q: any, i: number) => (
            <article className="panel" key={i}>
              <h4>Question {i + 1}</h4>
              <QuestionFields
                q={q}
                calculatorPermissionEditable={false}
                pictures={false}
                edit={(changes) => {
                  value.items[i] = { ...q, ...changes };
                  edit(JSON.stringify(value, null, 2));
                }}
              />
              <p>Source: {q.sourceId}</p>
            </article>
          ))}
        </section>
      );
    } catch (e) {
      return (
        <p className="warning">
          Invalid draft shape. Repair the editable JSON below before review.
        </p>
      );
    }
  }
  if (!["practice", "course"].includes(artifact.action)) return null;
  try {
    parseDraft(artifact);
  } catch (e) {
    return (
      <p className="warning">
        {(e as Error).message} Use the draft text to repair the object before
        review.
      </p>
    );
  }
  const value = JSON.parse(artifact.body);
  const update = (fn: () => void) => {
    fn();
    edit(JSON.stringify(value, null, 2));
  };
  const cardFields = (
    cards: { term: string; definition: string; explanation: string }[],
  ) =>
    cards.map((card, i) => (
      <article className="panel" key={i}>
        <h4>Card {i + 1}</h4>
        {(["term", "definition", "explanation"] as const).map((k) => (
          <label key={k}>
            {k === "term"
              ? "Prompt"
              : k === "definition"
                ? "Expected answer"
                : "Explanation"}
            <textarea
              value={card[k]}
              onChange={(e) =>
                update(() => {
                  card[k] = e.target.value;
                })
              }
            />
          </label>
        ))}
      </article>
    ));
  return (
    <section className="panel">
      <h3>Review the proposed learning objects</h3>
      <p>
        Check source support, expected answers and suitability before accepting.
        These objects have no learning evidence yet.
      </p>
      <label>
        Proposed title
        <input
          value={value.title}
          onChange={(e) =>
            update(() => {
              value.title = e.target.value;
            })
          }
        />
      </label>
      {artifact.action === "practice" ? (
        cardFields(value.cards)
      ) : (
        <>
          <label>
            Course subject
            <input
              value={value.subject}
              onChange={(e) =>
                update(() => {
                  value.subject = e.target.value;
                })
              }
            />
          </label>
          <label>
            Course description
            <textarea
              value={value.description}
              onChange={(e) =>
                update(() => {
                  value.description = e.target.value;
                })
              }
            />
          </label>
          {value.objectives.map((o: any, i: number) => (
            <article className="panel" key={i}>
              <label>
                Objective {i + 1}
                <input
                  value={o.title}
                  onChange={(e) =>
                    update(() => {
                      o.title = e.target.value;
                    })
                  }
                />
              </label>
              <p>
                Source:{" "}
                {
                  artifact.context.find(
                    (c) => c.kind === "source" && c.id === o.sourceId,
                  )?.title
                }
              </p>
              <p>
                {o.reuseSetId
                  ? "Reuse: " +
                    artifact.context.find(
                      (c) => c.kind === "card" && c.id === o.reuseSetId,
                    )?.title
                  : "Create practice below"}
              </p>
              {!o.reuseSetId && cardFields(o.cards)}
              <h4>Production activity: {o.activity.kind}</h4>
              <Rich text={o.activity.prompt} />
              {(
                [
                  "title",
                  "prompt",
                  "answer",
                  "explanation",
                  "hint",
                  "rubric",
                ] as const
              )
                .filter((k) =>
                  o.activity.kind === "argument"
                    ? k !== "answer"
                    : k !== "rubric",
                )
                .map((k) => (
                  <label key={k}>
                    {k === "answer"
                      ? "Expected answer"
                      : k === "rubric"
                        ? "Human review rubric"
                        : k}
                    <textarea
                      value={o.activity[k] || ""}
                      onChange={(e) =>
                        update(() => {
                          o.activity[k] = e.target.value;
                        })
                      }
                    />
                  </label>
                ))}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
