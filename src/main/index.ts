import { app, BrowserWindow, ipcMain, Menu, nativeImage, session, shell, Tray, type IpcMainInvokeEvent } from "electron";
import { join } from "node:path";
import type { ListenerPhase, MailHawkState, MatchNotification } from "../shared/state";
import { checkpointFile } from "./checkpoint";
import { loadCredentials } from "./config";
import { connectUniMail } from "./unimail";
import { watchInbox } from "./watch-inbox";

const WEBMAIL_URL = "https://webmail.tu-dortmund.de/roundcubemail/public_html/";

const matches = new Map<string, MatchNotification>();
let state: MailHawkState = { revision: 0, phase: "starting", status: "Starting MailHawk…", recentSyncs: [], matches: [] };
let window: BrowserWindow | undefined;
let tray: Tray | undefined;
let watcher: ReturnType<typeof watchInbox> | undefined;
let quitting = false;

function publish(update: Partial<Omit<MailHawkState, "revision">>) {
  state = { ...state, ...update, revision: state.revision + 1 };
  if (window && !window.isDestroyed()) {
    window.webContents.send("mailhawk:state-changed", state);
  }
}

function setStatus(status: string, phase: ListenerPhase) {
  if (status === state.status && phase === state.phase) return;
  const watchingSince = phase !== "watching" ? undefined : state.watchingSince ?? new Date().toISOString();
  publish({ status, phase, watchingSince });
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

function recordSync(at: Date) {
  const since = at.getTime() - 24 * 3_600_000;
  const recentSyncs = [...state.recentSyncs.filter((time) => Date.parse(time) >= since), at.toISOString()].slice(-1_000);
  publish({ lastCheckedAt: at.toISOString(), recentSyncs });
}

function showWindow() {
  if (!window || quitting) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

function assertMainWindow(event: IpcMainInvokeEvent) {
  if (!window || event.sender !== window.webContents ||
    event.senderFrame !== window.webContents.mainFrame) {
    throw new Error("Unrecognized MailHawk window.");
  }
}

async function start() {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  // One logo (assets/logo.png, rendered from assets/logo.svg) for the tray, the window and the top bar.
  const logo = nativeImage.createFromPath(join(app.getAppPath(), "assets/logo.png"));
  tray = new Tray(logo.resize({ width: 32, height: 32, quality: "best" }));
  tray.setToolTip("MailHawk");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Show MailHawk", click: showWindow },
    { label: "Quit MailHawk", click: () => app.quit() },
  ]));

  window = new BrowserWindow({
    width: 720,
    height: 480,
    minWidth: 440,
    minHeight: 400,
    title: "MailHawk",
    icon: logo,
    backgroundColor: "#0B0F13",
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
    assertMainWindow(event);
    return state;
  });
  ipcMain.handle("mailhawk:open-webmail", async (event) => {
    assertMainWindow(event);
    await shell.openExternal(WEBMAIL_URL);
  });
  await window.loadFile(join(__dirname, "../renderer/index.html"));

  const directory = app.getPath("userData");
  let credentials;
  try {
    credentials = await loadCredentials(directory);
  } catch (error) {
    setStatus(error instanceof Error ? error.message : "Could not read MailHawk configuration.", "stopped");
    return;
  }
  if (quitting) return;

  watcher = watchInbox({
    account: credentials.user,
    checkpoints: checkpointFile(join(directory, "inbox-checkpoint.json")),
    connect: () => connectUniMail(credentials),
    onStatus: setStatus,
    onMatch: addMatch,
    onChecked: recordSync,
  });
  watcher.done.catch(() =>
    setStatus("The inbox listener stopped unexpectedly. Restart MailHawk to try again.", "stopped"));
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
