// The way between the boards and the rest of Lumen. They are separate pages, so everything is saved before one closes.
import { askQuit } from "../confirm";
import { leave } from "../quit";
const visit = (hash: string) => void leave(() => { history.replaceState(null, "", location.pathname + hash); location.reload(); }, askQuit);
export const openBoards = () => visit("#board");
export const openLumen = () => visit("#page=home");
