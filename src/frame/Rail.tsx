// The icons down the left edge: every part of Lumen, one press away.
import { ChartColumn, Keyboard, LayoutDashboard, LibraryBig, GraduationCap, Layers, Moon, Settings, Sun, SunMoon, Trash2, type LucideIcon } from "lucide-react";
import type { Page } from "../model";
import { dropTarget } from "../organize";
import type { Verb } from "../routes";

export type Part = Verb["id"] | "courses" | "boards" | "settings" | "trash";
const parts: { id: Part; label: string; icon: LucideIcon; warm?: Page }[] = [
  { id: "study", label: "Today", icon: Sun },
  { id: "courses", label: "Courses", icon: GraduationCap, warm: "courses" },
  { id: "boards", label: "Boards", icon: LayoutDashboard, warm: "board" },
  { id: "practice", label: "Practice", icon: Layers },
  { id: "library", label: "Library", icon: LibraryBig },
  { id: "progress", label: "Progress", icon: ChartColumn },
];
export function Rail({ part, dark, trash, backup, enabled, open, turn, keys }: {
  part?: Part; dark: boolean; trash: number; backup: { stale: boolean; label: string }; enabled: boolean;
  open: (part: Part) => void; turn: () => void; keys: () => void;
}) {
  const at = (id: Part) => ({ "aria-current": part === id ? ("page" as const) : undefined, onClick: () => open(id) });
  return <div className="rail">
    <nav aria-label="Workspace">
      {parts.map(({ id, label, icon: Icon, warm }) => <button key={id} data-warm-verb={warm ? undefined : id} data-warm-page={warm} data-tip={label} disabled={!enabled && (id === "courses" || id === "boards")} {...at(id)}><Icon size={18} aria-hidden /><span>{label}</span></button>)}
    </nav>
    <div className="rail-foot">
      <button data-tip="Recently deleted" {...at("trash")} {...dropTarget("trash", "set note")}><Trash2 size={18} aria-hidden /><span>Recently deleted</span>{trash > 0 && <span className="sr-only"> ({trash})</span>}</button>
      <button aria-label="Toggle theme" data-tip={dark ? "Light look" : "Dark look"} onClick={turn}>{dark ? <SunMoon size={18} aria-hidden /> : <Moon size={18} aria-hidden />}<span>{dark ? "Light look" : "Dark look"}</span></button>
      <button data-tip="Keyboard shortcuts" data-keys="?" disabled={!enabled} onClick={keys}><Keyboard size={18} aria-hidden /><span>Keyboard shortcuts</span></button>
      <button data-warm-page="settings" data-tip={"Settings & backup\n" + backup.label} data-stale={backup.stale || undefined} {...at("settings")}><Settings size={18} aria-hidden /><span>Settings &amp; backup</span></button>
    </div>
  </div>;
}
