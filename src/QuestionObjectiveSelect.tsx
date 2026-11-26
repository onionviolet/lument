import type { Workspace } from "./model";
import { questionObjectiveChoices } from "./question-objective-choices";

export function QuestionObjectiveSelect({ w, value, change }: { w: Workspace; value?: string; change: (id: string | undefined) => void }) {
  const choices = questionObjectiveChoices(w);
  return <label>Linked objective (optional)
    <select aria-label="Linked objective (optional)" value={value || ""} onChange={(event) => change(event.target.value || undefined)}>
      <option value="">Standalone question</option>
      {value && !choices.some((choice) => choice.id === value) && <option value={value} disabled>Unavailable objective ({value})</option>}
      {choices.map((choice, index) => <option key={`${index}:${choice.id}`} value={choice.id}>{choice.label}</option>)}
    </select>
  </label>;
}
