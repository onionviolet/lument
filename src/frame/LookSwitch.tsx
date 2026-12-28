// Dark or light, one press. In the strip on a computer, in the drawer on a phone.
import { Moon, Sun } from "lucide-react";
import type { Look } from "./look";

export function LookSwitch({ look, pick, words }: { look: Look; pick: (look: Look) => void; words?: boolean }) {
  const other = look === "dark" ? "light" : "dark";
  return <button className="look-switch" data-look={look} aria-label="Toggle theme" aria-description={look === "dark" ? "Dark now" : "Light now"} data-tip={words ? undefined : `Switch to ${other}`} onClick={() => pick(other)}>
    <i aria-hidden><Moon size={13} /><Sun size={13} /></i>{words && <span>{look === "dark" ? "Dark" : "Light"}</span>}
  </button>;
}
