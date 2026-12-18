import { app, BrowserWindow, ipcMain, Menu, session, Tray } from "electron";
import { join } from "node:path";
import type { MailHawkState, MatchNotification } from "../shared/state";
import { checkpointFile } from "./checkpoint";
import { loadCredentials } from "./config";
import { connectUniMail } from "./unimail";
import { watchInbox } from "./watch-inbox";

const matches = new Map<string, MatchNotification>();
let state: MailHawkState = { revision: 0, status: "Starting MailHawk…", matches: [] };
let window: BrowserWindow | undefined;
let tray: Tray | undefined;
let watcher: ReturnType<typeof watchInbox> | undefined;
let quitting = false;

function publish(update: Partial<Pick<MailHawkState, "status" | "matches">>) {
  state = { ...state, ...update, revision: state.revision + 1 };
  if (window && !window.isDestroyed()) {
    window.webContents.send("mailhawk:state-changed", state);
  }
}

function setStatus(status: string) {
  if (status !== state.status) publish({ status });
}

function addMatch(match: MatchNotification) {
  if (matches.has(match.key)) return;
  matches.set(match.key, match);
  publish({ matches: [...matches.values()].reverse()
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)) });
  if (process.platform === "win32") {
    tray?.displayBalloon({ title: "MailHawk", content: match.subject });
  }
}

function showWindow() {
  if (!window || quitting) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

async function start() {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  tray = new Tray(join(app.getAppPath(), "assets/tray.png"));
  tray.setToolTip("MailHawk");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Show MailHawk", click: showWindow },
    { label: "Quit MailHawk", click: () => app.quit() },
  ]));

  window = new BrowserWindow({
    width: 720,
    height: 480,
    title: "MailHawk",
    backgroundColor: "#ffffff",
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    window?.hide();
  });
  window.once("closed", () => { window = undefined; });
  ipcMain.handle("mailhawk:get-state", (event): MailHawkState => {
    if (!window || event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame) {
      throw new Error("Unrecognized MailHawk window.");
    }
    return state;
  });
  await window.loadFile(join(__dirname, "../renderer/index.html"));

  const directory = app.getPath("userData");
  let credentials;
  try {
    credentials = await loadCredentials(directory);
  } catch (error) {
    setStatus(error instanceof Error ? error.message : "Could not read MailHawk configuration.");
    return;
  }
  if (quitting) return;

  watcher = watchInbox({
    account: credentials.user,
    checkpoints: checkpointFile(join(directory, "inbox-checkpoint.json")),
    connect: () => connectUniMail(credentials),
    onStatus: setStatus,
    onMatch: addMatch,
  });
  watcher.done.catch(() => setStatus("The inbox listener stopped unexpectedly. Restart MailHawk to try again."));
}

if (app.requestSingleInstanceLock()) {
  app.on("second-instance", showWindow);
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", (event) => {
    quitting = true;
    if (!watcher) return;
    event.preventDefault();
    const activeWatcher = watcher;
    watcher = undefined;
    void activeWatcher.stop().catch(() => undefined).finally(() => app.quit());
  });
  app.on("will-quit", () => tray?.destroy());
  void app.whenReady().then(start).catch(() => {
    console.error("Could not start the MailHawk window.");
    app.exit(1);
  });
} else {
  app.quit();
}
