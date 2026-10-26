const {
  app,
  BrowserWindow,
  protocol,
  net,
  shell,
  ipcMain,
  globalShortcut,
  Menu,
  dialog,
} = require("electron");
const {
  readFile,
  writeFile,
  rename,
  mkdir,
  stat,
} = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
app.setName("Lumen");
app.setPath(
  "userData",
  process.env.LUMEN_DESKTOP_PROFILE ||
    path.join(app.getPath("appData"), "Lumen Desktop"),
);
protocol.registerSchemesAsPrivileged([
  {
    scheme: "lumen",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      allowServiceWorkers: true,
      stream: true,
    },
  },
]);
const shortcut = "CommandOrControl+Shift+Space";
const root = path.resolve(__dirname, "../dist");
let win,
  preferences = { globalCapture: false },
  shortcutAvailable = false,
  pendingFiles = [],
  rendererReady = false;
const settings = path.join(app.getPath("userData"), "desktop-preferences.json");
const external = (url) => {
  try {
    const u = new URL(url);
    return (
      ["https:", "http:"].includes(u.protocol) && !u.username && !u.password
    );
  } catch {
    return false;
  }
};
const trusted = (e) =>
  e.sender === win?.webContents &&
  e.senderFrame === win.webContents.mainFrame &&
  e.senderFrame.url.startsWith("lumen://app/");
const info = () => ({
  globalCapture: preferences.globalCapture,
  shortcutAvailable,
});
function capture() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  win.webContents.send("lumen:capture");
}
function register() {
  globalShortcut.unregister(shortcut);
  shortcutAvailable =
    preferences.globalCapture && globalShortcut.register(shortcut, capture);
}
async function deliverFile(file) {
  const size = (await stat(file)).size;
  if (size > 20 * 1024 * 1024) throw new Error("Choose a file up to 20 MB.");
  const bytes = new Uint8Array(await readFile(file));
  win.webContents.send("lumen:file", { name: path.basename(file), bytes });
}
app.on("open-file", (e, file) => {
  e.preventDefault();
  if (win && rendererReady)
    deliverFile(file).catch((error) =>
      dialog.showErrorBox("Could not open file", error.message),
    );
  else pendingFiles.push(file);
});
app.on("open-url", (e, url) => {
  e.preventDefault();
  try {
    const u = new URL(url);
    if (u.protocol === "lumen:" && u.hostname === "app" && win)
      win.loadURL("lumen://app/" + u.hash);
  } catch {}
});
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    win?.show();
    win?.focus();
  });
  app
    .whenReady()
    .then(async () => {
      if (process.platform === "darwin")
        app.dock.setIcon(path.join(__dirname, "assets/lumen.png"));
      await mkdir(app.getPath("userData"), { recursive: true });
      try {
        const p = JSON.parse(await readFile(settings, "utf8"));
        preferences.globalCapture = p.globalCapture === true;
      } catch {}
      protocol.handle("lumen", async (request) => {
        const u = new URL(request.url);
        if (u.hostname !== "app" || !["GET", "HEAD"].includes(request.method))
          return new Response("Not found", { status: 404 });
        let file;
        try {
          file = path.resolve(
            root,
            "." +
              decodeURIComponent(
                u.pathname === "/" ? "/index.html" : u.pathname,
              ),
          );
        } catch {
          return new Response("Invalid path", { status: 400 });
        }
        if (!file.startsWith(root + path.sep))
          return new Response("Not found", { status: 404 });
        try {
          const response = await net.fetch(pathToFileURL(file).href);
          const headers = new Headers(response.headers);
          headers.set(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' http://127.0.0.1:* http://localhost:* https:; object-src 'none'; frame-src 'none'; base-uri 'none'",
          );
          return new Response(response.body, {
            status: response.status,
            headers,
          });
        } catch {
          return new Response("Not found", { status: 404 });
        }
      });
      win = new BrowserWindow({
        width: 1360,
        height: 940,
        minWidth: 380,
        minHeight: 540,
        show: !process.env.LUMEN_DESKTOP_TEST,
        title: "Lumen",
        icon: path.join(__dirname, "assets/lumen.png"),
        webPreferences: {
          preload: path.join(__dirname, "preload.cjs"),
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          webSecurity: true,
        },
      });
      win.webContents.session.setPermissionRequestHandler(
        (wc, permission, cb) =>
          cb(
            wc === win.webContents &&
              permission === "clipboard-sanitized-write",
          ),
      );
      win.webContents.session.setPermissionCheckHandler(() => false);
      win.webContents.setWindowOpenHandler(({ url }) => {
        if (external(url)) shell.openExternal(url);
        return { action: "deny" };
      });
      win.webContents.on("will-navigate", (event, url) => {
        if (!url.startsWith("lumen://app/")) {
          event.preventDefault();
          if (external(url)) shell.openExternal(url);
        }
      });
      for (const name of ["info", "global-capture", "reveal", "ready"])
        ipcMain.handle("lumen:" + name, async (e, value) => {
          if (!trusted(e)) throw new Error("Desktop action denied.");
          if (name === "info") return info();
          if (name === "ready") {
            rendererReady = true;
            const files = pendingFiles;
            pendingFiles = [];
            for (const file of files) await deliverFile(file);
            return;
          }
          if (name === "reveal") {
            const error = await shell.openPath(app.getPath("userData"));
            if (error) throw new Error(error);
            return;
          }
          if (typeof value !== "boolean")
            throw new Error("Invalid shortcut preference.");
          const next = { globalCapture: value };
          await writeFile(settings + ".tmp", JSON.stringify(next));
          await rename(settings + ".tmp", settings);
          preferences = next;
          register();
          return info();
        });
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          {
            label: "Lumen",
            submenu: [
              { role: "about" },
              { type: "separator" },
              { role: "quit" },
            ],
          },
          {
            label: "File",
            submenu: [
              {
                label: "Quick capture",
                accelerator: "CommandOrControl+Shift+C",
                click: capture,
              },
              {
                label: "Open document or photo…",
                accelerator: "CommandOrControl+O",
                click: async () => {
                  const picked = await dialog.showOpenDialog(win, {
                    properties: ["openFile"],
                  });
                  if (!picked.canceled)
                    deliverFile(picked.filePaths[0]).catch((e) =>
                      dialog.showErrorBox("Could not open file", e.message),
                    );
                },
              },
              { type: "separator" },
              { role: "close" },
            ],
          },
          {
            label: "Edit",
            submenu: [
              { role: "undo" },
              { role: "redo" },
              { type: "separator" },
              { role: "cut" },
              { role: "copy" },
              { role: "paste" },
              { role: "selectAll" },
            ],
          },
          {
            label: "View",
            submenu: [
              { role: "reload" },
              { role: "resetZoom" },
              { role: "zoomIn" },
              { role: "zoomOut" },
              { role: "togglefullscreen" },
            ],
          },
        ]),
      );
      win.webContents.on("did-start-loading", () => {
        rendererReady = false;
      });
      register();
      await win.loadURL("lumen://app/");
    })
    .catch((e) => {
      console.error(e);
      if (!process.env.LUMEN_DESKTOP_TEST)
        dialog.showErrorBox("Lumen could not start", e.message);
      app.exit(1);
    });
  app.on("window-all-closed", () => app.quit());
  app.on("will-quit", () => globalShortcut.unregisterAll());
}
