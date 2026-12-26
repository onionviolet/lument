import { useEffect } from "react";

/** Nothing can be typed in a window that can't save, so nothing typed can be lost. Searching still works. */
function useNoTyping() {
  useEffect(() => {
    const stop = (e: Event) => {
      const field = e.target as HTMLElement | null;
      if (!(field instanceof HTMLInputElement && (field.type === "search" || field.placeholder.startsWith("Search")))) e.preventDefault();
    };
    document.addEventListener("beforeinput", stop, true);
    return () => document.removeEventListener("beforeinput", stop, true);
  }, []);
}
/** For a window that has stopped saving. The save bar says why and what to do. */
export function NoMoreTyping() {
  useNoTyping();
  return null;
}
/** Shown in a window that can't save, because another Lumen window is open. */
export function ReadingOnly({ free }: { free: boolean }) {
  useNoTyping();
  return (
    <div className="notice" role="status">
      {free ? "The other Lumen window is closed. You can work here now." : "Lumen is open in another window, so this one only shows your library. Close the other window to work here."}
      {free && <button className="small" onClick={() => location.reload()}>Work here</button>}
    </div>
  );
}
