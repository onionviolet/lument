// Dark or light, for this device. Kept outside the library so the right one is on before anything has loaded.
import type { Palette } from "../model";
export type Look = "dark" | "light";
const KEY = "lumen.look.v1";
/** Dark until the learner picks light. */
export function readLook(): Look { try { return localStorage.getItem(KEY) === "light" ? "light" : "dark"; } catch { return "dark"; } }
export function keepLook(look: Look) { try { localStorage.setItem(KEY, look); } catch { /* It lasts until Lumen closes. */ } }
/** "ink" is Lumen's own look. The older palettes stay in Settings. */
export function wear(look: Look, palette?: Palette) {
  document.documentElement.dataset.theme = look;
  document.documentElement.dataset.palette = palette ?? "ink";
}
