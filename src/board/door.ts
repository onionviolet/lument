// The way between the boards and the rest of Lumen. They are separate pages, so everything is saved before one closes.
import { askQuit } from "../confirm";
import { leave } from "../quit";
const visit = (hash: string) => void leave(() => { history.replaceState(null, "", location.pathname + hash); location.reload(); }, askQuit);
/** In place of a board's id: the page that starts one. */
export const NEW = "new";
export const boardAddress = (id?: string) => (id ? "#board&id=" + encodeURIComponent(id) : "#board");
export const boardInAddress = () => new URLSearchParams(location.hash.slice(1).replace(/^board&?/, "")).get("id");
export const openBoards = (id?: string) => visit(boardAddress(id));
export const openLumen = () => visit("#page=home");
