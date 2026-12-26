// Closing Lumen. Nothing that is still on its way to the disk may be dropped without a word, and nobody may be kept from
// leaving either: when saving can't finish, they choose.
export interface Leaving {
  /** Everything is on the disk. */
  clear: boolean;
  /** Why the last save failed, if it did. */
  failed: string;
  /** What quitting now would lose, in words. */
  lost: string;
}
export type QuitAnswer = "stay" | "again" | "leave";
const nothing: Leaving = { clear: true, failed: "", lost: "" };
let look: (first: boolean) => Leaving = () => nothing;
/** The library says how far saving is. `first` also hands in what is being typed and starts a save. */
export function onLeaving(say: typeof look) { look = say; return () => { if (look === say) look = () => nothing; }; }

/** Gives a save under way up to three seconds. A save that has failed isn't waited for. */
export async function leave(quit: () => unknown, ask: (at: Leaving) => Promise<QuitAnswer>) {
  for (;;) {
    let at = look(true);
    for (let i = 0; !at.clear && i < (at.failed ? 5 : 30); i++) {
      await new Promise((ok) => setTimeout(ok, 100));
      at = look(false);
    }
    if (at.clear) return void quit();
    const answer = await ask(at);
    if (answer === "leave") return void quit();
    if (answer === "stay") return;
  }
}
