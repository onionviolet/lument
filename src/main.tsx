import { prepareDesktopWorkspace } from "./tauri-desktop";
import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { twoCopies } from "./db";
import { claimLibrary } from "./owner";
import { TwoCopiesFound } from "./TwoCopiesFound";
// PDF.js viewer styles must precede Lumen's own so style.css wins the cascade.
// Kept in the entry so lazy page loading cannot reorder them.
import "pdfjs-dist/web/pdf_viewer.css";
import "./style.css";
import "katex/dist/katex.min.css";
// Before anything is read, moved over or repaired: only one window may save.
claimLibrary().then(async (right) => {
  const copies = await twoCopies().catch(() => undefined);
  if (copies) return copies;
  if (right === "saves") await prepareDesktopWorkspace();
}).then((copies) => {
  if (copies) return createRoot(document.getElementById("root")!).render(<React.StrictMode><TwoCopiesFound {...copies} /></React.StrictMode>);
  if (location.hash === "#rehearsal") history.replaceState(history.state, "", "#page=file-study");
  if (location.hash.startsWith("#desk")) return import("./desk/Desk").then(({ default: Desk }) => createRoot(document.getElementById("root")!).render(<React.StrictMode><Desk /></React.StrictMode>));
  // A build made with VITE_FRONT=board opens on the study boards. Every other page stays where it was.
  if (location.hash.startsWith("#board") || (import.meta.env.VITE_FRONT === "board" && !location.hash)) return import("./board/Board").then(({ default: Board }) => createRoot(document.getElementById("root")!).render(<React.StrictMode><Board /></React.StrictMode>));
  createRoot(document.getElementById("root")!).render(<React.StrictMode><App /></React.StrictMode>);
}).catch(error => {
  const root = document.getElementById("root")!;
  const heading = document.createElement("h1"); heading.textContent = "Workspace transfer paused";
  const detail = document.createElement("p"); detail.textContent = String(error);
  root.replaceChildren(heading, detail);
});
if (!window.lumenDesktop && "serviceWorker" in navigator && import.meta.env.PROD)
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
