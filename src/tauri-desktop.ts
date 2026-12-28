// Keep the browser/Electron contract while moving native privileges into bounded Rust commands.
import { askQuit } from "./confirm";
import { leave } from "./quit";
import { isTauri, invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
if (isTauri()) {
  const subscriptions = new Set<Promise<unknown>>();
  const subscribe = <T>(event: string, callback: (payload: T) => void) => {
    let cancelled = false;
    const pending = listen<T>(event, (e) => {
      if (!cancelled) callback(e.payload);
    });
    subscriptions.add(pending);
    void pending.finally(() => subscriptions.delete(pending));
    return () => {
      cancelled = true;
      void pending.then((unlisten) => unlisten());
    };
  };
  window.lumenDesktop = {
    saveDownload: async (name, blob) =>
      invoke("save_download", await blob.arrayBuffer(), {
        headers: { "x-lumen-name": encodeURIComponent(name) },
      }),
    backupFolder: () => invoke<string | null>("backup_folder_get"),
    chooseBackupFolder: () => invoke<string | null>("backup_folder_choose"),
    clearBackupFolder: () => invoke<void>("backup_folder_clear"),
    saveToBackupFolder: async (name, blob) =>
      invoke<string>("backup_to_folder", await blob.arrayBuffer(), {
        headers: { "x-lumen-name": encodeURIComponent(name) },
      }),
    reader: {
      state: () => invoke("reader_state"),
      choose: () => invoke("reader_choose"),
      switchFolder: (folder) => invoke("reader_switch", { folder }),
      forget: (folder) => invoke("reader_forget", { folder }),
      list: (directory) => invoke("reader_list", { directory }),
      scan: (folder) => invoke("reader_scan", { folder }),
      readStudyFile: (folder, name) => invoke("reader_scan_read", { folder, name }),
      open: (path) => invoke("reader_open", { path }),
      read: (path) => invoke("reader_read", { path }),
      onOpen: (callback) => subscribe("lumen:reader", callback),
      onError: (callback) => subscribe<string>("lumen:reader-error", callback),
    },
    requests: {
      take: () => invoke<unknown[]>("requests_take"),
      receipt: (id, receipt) => invoke<void>("request_receipt", { id, receipt }),
      onRequest: (callback) => subscribe("lumen:requests", callback),
    },
    board: {
      // Vision is part of macOS. Elsewhere the button stays away.
      ...(/Mac/.test(navigator.userAgent) ? { readPicture: async (picture: Blob) => invoke("read_picture", await picture.arrayBuffer()) } : {}),
      shared: {
        get: () => invoke("shared_get"),
        choose: () => invoke("shared_choose"),
        clear: () => invoke("shared_clear"),
        list: () => invoke("shared_list"),
        read: (board, device) => invoke("shared_read", { board, device }),
        write: (board, device, bytes) => invoke("shared_write", bytes, { headers: { "x-lumen-board": board, "x-lumen-device": device } }),
        picture: (name) => invoke("shared_picture", { name }),
        putPicture: (name, bytes) => invoke("shared_put_picture", bytes, { headers: { "x-lumen-picture": name } }),
      },
    },
    ready: async () => {
      await Promise.all([...subscriptions]);
      await invoke("desktop_ready");
    },
    info: () => invoke("desktop_info"),
    setGlobalCapture: (enabled) => invoke("global_capture", { enabled }),
    revealData: () => invoke("reveal_data"),
    freeSpace: () => invoke("free_space"),
    onCapture: (callback) => subscribe("lumen:capture", callback),
    onCloseTab: (callback) => subscribe("lumen:close-tab", callback),
    onFile: (callback) =>
      subscribe<{ name: string; bytes: number[] }>("lumen:file", (f) =>
        callback({ name: f.name, bytes: new Uint8Array(f.bytes) }),
      ),
  };
  // On a Mac the window's own buttons sit in the tab strip, and the strip moves the window. In full screen they are away.
  if (/Mac/.test(navigator.userAgent)) {
    const grip = document.createElement("div");
    grip.className = "drag-bar"; grip.dataset.tauriDragRegion = "";
    document.body.append(grip);
    const place = async () => { document.documentElement.dataset.titlebar = (await getCurrentWindow().isFullscreen()) ? "away" : "over"; };
    document.documentElement.dataset.titlebar = "over";
    void place();
    void getCurrentWindow().onResized(() => void place());
  }
  let quitting = false;
  // Both the window's close button and Cmd+Q come here.
  const requestQuit = async () => {
    if (quitting) return;
    quitting = true;
    try {
      await leave(() => invoke("desktop_quit"), askQuit);
    } finally {
      quitting = false;
    }
  };
  void getCurrentWindow().onCloseRequested((event) => {
    event.preventDefault();
    void requestQuit();
  });
  void listen("lumen:quit-request", () => void requestQuit());
  document.addEventListener("click", (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>("a[href]");
    if (!a) return;
    const u = new URL(a.href, location.href);
    if (u.origin !== location.origin) {
      e.preventDefault();
      void invoke("external_url", { url: u.href }).catch((error) =>
        window.alert(String(error)),
      );
    }
  });
  void listen<string>("lumen:error", (e) => window.alert(e.payload));
}

// Run before React can seed a demo workspace. Never merge or overwrite an existing profile.
export async function prepareDesktopWorkspace() {
  if (!isTauri()) return;
  const bytes = await invoke<ArrayBuffer>("migration_backup");
  if (!bytes?.byteLength) return;
  const { load, save, putBlobs, getBlob, stable } = await import("./db");
  const { readBackup } = await import("./backup");
  const { sha256, externalize } = await import("./media");
  const backup = await readBackup(new Blob([bytes]));
  const normalized = await externalize(backup.workspace);
  const expected = normalized.workspace;
  const blobs = new Map([...backup.blobs, ...normalized.blobs]);
  const existing = await load();
  if (existing && stable(existing) !== stable(expected)) {
    throw new Error(
      "A workspace already exists here. Transfer paused to protect it. Your Electron workspace and transfer backup are unchanged.",
    );
  }
  await putBlobs(blobs);
  if (!existing) await save(expected);
  if (stable(await load()) !== stable(expected))
    throw new Error(
      "Transfer verification failed. Keep using Electron; the original is unchanged.",
    );
  for (const [hash, original] of blobs) {
    const copied = await getBlob(hash);
    if (
      !copied ||
      copied.type !== original.type ||
      copied.size !== original.size ||
      (await sha256(await copied.blob.arrayBuffer())) !== hash
    )
      throw new Error("Transferred media did not match the backup.");
  }
  const navigation = await invoke<string | null>("migration_navigation");
  if (navigation && !localStorage.getItem("lumen.navigation.v1")) {
    JSON.parse(navigation); // Validate the JSON before preserving the known navigation key.
    localStorage.setItem("lumen.navigation.v1", navigation);
  }
  await invoke("migration_complete");
}
