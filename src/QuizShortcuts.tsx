export default function QuizShortcuts({ enabled, change, keys, exam, forward }: {
  enabled: boolean; change: (enabled: boolean) => void; keys: string; exam: boolean; forward: boolean;
}) {
  return <details className="quiz-keys" onKeyDown={event => event.stopPropagation()}>
    <summary>Keyboard shortcuts · {enabled ? "On" : "Off"}</summary>
    <label className="check">
      <input type="checkbox" checked={enabled} onChange={event => change(event.target.checked)} />
      Enable quiz shortcuts on this device
    </label>
    <p>{keys} · Enter {exam ? "next" : "check, then next"} · N or Right arrow next
      {forward ? "" : " · P or Left arrow back"}{exam ? " · F flag" : ""}.</p>
    <p>Quiz shortcuts apply outside typing fields; arrow navigation also excludes answer inputs. Turn them off to prevent accidental quiz actions from keys or dictation. Buttons and answer fields keep their normal keyboard controls.</p>
  </details>;
}
