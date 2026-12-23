import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  net,
  shell,
  nativeImage,
  session,
} from "electron";
import {
  EXTERNAL_LINK_TEXT,
  externalUrl,
  isKnownExternalUrl,
  shownExternalUrl,
} from "./external-links";
import { basename, join } from "path";
import {
  APP_ENTRY_URL,
  APP_ORIGIN,
  registerAppScheme,
  serveRenderer,
} from "./app-protocol";
import { registerIpcHandlers } from "./ipc";
import { push } from "./ipc/handle";
import { warmUpDetector } from "./services/imagery/detection.service";
import { pruneExpiredTiles } from "./services/imagery/tiles.service";
import { configureCustomOverpass } from "./services/lots/overpass-client";
import { getSettings } from "./services/core/settings.service";
import {
  BASEMAP_IMAGE_HOST_SUFFIXES,
  BASEMAP_IMAGE_HOSTS,
  ownImageHosts,
  isAllowedRendererImageUrl,
} from "@shared/renderer-image-hosts";
import { closeDb, getDb } from "./db/database";
import { closeCacheDb } from "./db/cache-database";
import { restrictDataFiles } from "./db/file-mode";
import { insertAiLogEntry } from "./db/ai-log.repo";
import { configureAiLog } from "./services/ai/ai-log.service";
import { effectiveAiLogRetention } from "@shared/ai-log";
import { configuredEgressHosts } from "@shared/egress-hosts";
import { IPC_PUSH } from "@shared/ipc-channels";
import { UpdateStatusSchema, WatchlistOpenedSchema } from "@shared/ipc-schema";
import {
  openWatchlistPath,
  watchlistPaths,
} from "./services/watchlists/open-file";
import { applyPendingDataReset } from "./services/core/data-reset.service";
import {
  electronNetTransport,
  fetchWithResilience,
  setHttpTransport,
  setUserAgent,
} from "./services/core/http.service";
import { setConfiguredEgressHosts } from "./services/core/egress";
import { installFileLogging, logToFile } from "./services/core/log.service";
import { startUpdateChecks } from "./services/core/update.service";
import {
  applyProxyPolicy,
  getPolicy,
  loadPolicy,
  policyWindowHosts,
  proxyPromptAllowed,
} from "./services/core/policy.service";
import {
  configureProxyAuth,
  currentProxyAuth,
} from "./services/core/proxy-auth.service";
import {
  electronSignInRequest,
  ProxySignInScheduler,
  signInToProxy,
  withProxySignIn,
} from "./services/core/proxy-signin.service";
import { ProxyAuthPushSchema } from "@shared/proxy-auth";
import { applyPendingRestore } from "./services/core/backup.service";
import { CLI_USAGE, parseCli, runCli, writeNew } from "./cli";
import { replicationFiles } from "./services/export/replication.service";
import { buildReport } from "./services/export/report.service";
import { writeZip } from "./services/io/zip";
import { jobs } from "./services/jobs/jobs.service";
import { listWatchlists } from "./services/watchlists/watchlists.service";
import { pruneGeocodingCache } from "./services/search/geocoding.service";

// Unpackaged dev runs are an unsigned generic "Electron", so macOS re-asks for
// the Keychain password on every start. A mock keychain avoids that; it is
// never enabled in packaged builds, which keep the real OS keychain. Keys
// saved in dev are therefore not readable by a packaged build.
if (process.platform === "darwin" && !app.isPackaged) {
  app.commandLine.appendSwitch("use-mock-keychain");
}

// End-to-end tests start the built app against a throw-away profile so they
// never read or change the user's watchlists. Unpackaged runs only.
const e2eUserData = process.env["GLO_E2E_USER_DATA"];
if (!app.isPackaged && e2eUserData) {
  app.setPath("userData", e2eUserData);
}
// They also run without a visible window by default, so a test run does not
// take the screen and keyboard focus from whoever works on the machine
// (GLO_E2E_SHOW=1 in the tests shows it). Unpackaged runs only.
const e2eHidden = !app.isPackaged && process.env["GLO_E2E_HIDDEN"] === "1";

// The renderer's own scheme must be known before the app is ready.
registerAppScheme();

// One instance per profile: two windows on the same database would overwrite each
// other's changes. A second start brings the running window to the front.
// Checked before anything touches the profile (the data reset below).
// A command for the app without a window (cli.ts); read from this start's
// command line only, never from a second start or a file handed over.
const cliCommand = parseCli(process.argv.slice(1));
if (cliCommand && "error" in cliCommand) {
  process.stderr.write(`${cliCommand.error}\n${CLI_USAGE}\n`);
  process.exit(2);
}
if (!app.requestSingleInstanceLock()) {
  if (cliCommand)
    process.stderr.write(
      "Grocery Lot Occupancy is open: quit it before running a command.\n",
    );
  process.exit(cliCommand ? 2 : 0);
}

/**
 * Watchlist files the file manager hands over: on the command line, from a
 * second start, or as a macOS event, which may come before the app is ready.
 * They wait until there is a window to show them.
 */
const filesToOpen = watchlistPaths(process.argv.slice(1), process.cwd());
let openFiles = (): void => undefined;
app.on("open-file", (event, path) => {
  event.preventDefault();
  filesToOpen.push(path);
  openFiles();
});

// "Delete all data" from the previous session runs before any file is open.
const userDataDir = app.getPath("userData");
const dataReset = applyPendingDataReset(userDataDir);

// Main-process console output also goes to <userData>/logs/main.log.
installFileLogging(join(userDataDir, "logs"));
// A command prints only its own lines, so a script can read them.
if (!cliCommand)
  console.info(
    `Grocery Lot Occupancy ${app.getVersion()} starting (${process.platform} ${process.arch}, Electron ${process.versions.electron}, packaged: ${app.isPackaged})`,
  );
if (dataReset.applied) console.info("Local data deleted as requested.");
if (dataReset.failed.length > 0) {
  console.error("Deleting local data failed for:", dataReset.failed);
}
// A backup restore confirmed in the previous session, before the database
// is opened (backup.service.ts).
const restore = applyPendingRestore(userDataDir);
if (restore.applied) {
  console.info(
    `Database backup restored; previous database kept as ${restore.keptAs}`,
  );
} else if (restore.problem) {
  console.error(`Database backup not restored (${restore.problem}).`);
}

// Machine-wide policy (docs/admin-guide.md), read once before the network
// stack starts: integrated-auth switches must be on the command line.
loadPolicy();
applyProxyPolicy((name, value) => app.commandLine.appendSwitch(name, value));
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection:", reason);
});
// Observes without replacing Electron's default crash dialog.
process.on("uncaughtExceptionMonitor", (error) => {
  logToFile("error", "Uncaught exception:", error);
});
app.on("render-process-gone", (_event, _contents, details) => {
  console.error("Renderer process gone:", details.reason, details.exitCode);
});
app.on("child-process-gone", (_event, details) => {
  console.error(
    "Child process gone:",
    details.type,
    details.reason,
    details.name ?? "",
    details.exitCode,
  );
});

function isRendererUrl(
  rawUrl: string,
  rendererUrl: string | undefined,
): boolean {
  try {
    if (rendererUrl)
      return new URL(rawUrl).origin === new URL(rendererUrl).origin;
    // The router keeps its route in the hash ("index.html#/settings"): a
    // reload of the app's own page from any route is the app's page.
    const target = new URL(rawUrl);
    target.hash = "";
    return target.origin === APP_ORIGIN && target.toString() === APP_ENTRY_URL;
  } catch {
    return false;
  }
}

/**
 * A crashed renderer would leave an empty window behind. The user is told
 * and can reload the page: the main process holds the data.
 */
function watchRenderer(window: BrowserWindow): void {
  let asking = false;
  const offerReload = async (
    message: string,
    detail: string,
  ): Promise<void> => {
    if (asking || window.isDestroyed()) return;
    asking = true;
    try {
      const { response } = await dialog.showMessageBox(window, {
        type: "error",
        buttons: ["Reload", "Quit"],
        defaultId: 0,
        cancelId: 1,
        message,
        detail: `${detail}\n\nWatchlists and counts are saved. Log: ${join(app.getPath("userData"), "logs", "main.log")}`,
      });
      if (window.isDestroyed()) return;
      if (response === 0) window.webContents.reload();
      else app.quit();
    } finally {
      asking = false;
    }
  };
  window.webContents.on("render-process-gone", (_event, details) => {
    if (details.reason === "clean-exit") return;
    void offerReload(
      "The window stopped working",
      `Reason: ${details.reason} (exit code ${details.exitCode}).`,
    );
  });
  window.on("unresponsive", () => {
    console.warn("Renderer unresponsive");
  });
}

// Resolved once and reused for both the BrowserWindow icon (title bar on
// Windows/Linux) and the macOS Dock icon set below — on macOS, Electron's
// `BrowserWindow` `icon` option only affects the window itself, never the
// Dock/Cmd+Tab icon, which otherwise falls back to the generic Electron
// logo while running unpackaged (a packaged build already gets the right
// icon from `electron-builder.json`'s `mac.icon`, baked into the bundle).
const appIcon = nativeImage.createFromPath(
  join(__dirname, "../../resources/icon.png"),
);

/** One question at a time: the window could otherwise stack them up. */
let externalLinkAsked = false;

/**
 * Opens a link of the window in the system's browser or mail program. The
 * sites the app links to open at once; for any other address the user sees
 * it and decides, in a dialog of the main process the window cannot answer.
 */
async function openExternalLink(
  window: BrowserWindow,
  rawUrl: string,
): Promise<void> {
  const target = externalUrl(rawUrl);
  if (!target) return;
  if (!isKnownExternalUrl(target)) {
    if (externalLinkAsked || window.isDestroyed()) return;
    externalLinkAsked = true;
    try {
      let language: keyof typeof EXTERNAL_LINK_TEXT = "en";
      try {
        const chosen = getSettings().language;
        if (chosen === "de" || chosen === "fr") language = chosen;
      } catch {
        // Unreadable settings: ask in English.
      }
      const text = EXTERNAL_LINK_TEXT[language];
      const { response } = await dialog.showMessageBox(window, {
        type: "question",
        message: text.message,
        detail: shownExternalUrl(target),
        buttons: [...text.buttons],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      if (response !== 1) return;
    } finally {
      externalLinkAsked = false;
    }
  }
  await shell.openExternal(target);
}

/**
 * Main process: app lifecycle + window. Security baseline:
 * contextIsolation on, sandbox on, nodeIntegration off. The renderer reaches
 * Node exclusively via the IPC channels exposed in the preload.
 */
function createWindow(): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 940,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    title: "Grocery Lot Occupancy",
    icon: appIcon,
    webPreferences: {
      preload: join(__dirname, "../preload/index.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // Release builds have no developer tools: they would give whoever
      // sits at the window (or a shortcut) a console in the app's origin.
      devTools: !app.isPackaged,
      // A window that is never shown would otherwise throttle timers and
      // animation frames like a background tab.
      backgroundThrottling: !e2eHidden,
    },
  });

  mainWindow.on("ready-to-show", () => {
    if (!e2eHidden) mainWindow.show();
  });
  watchRenderer(mainWindow);

  // Renderer warnings and errors are part of the support log as well.
  mainWindow.webContents.on("console-message", (details) => {
    if (details.level !== "warning" && details.level !== "error") return;
    logToFile(
      details.level === "error" ? "error" : "warn",
      `[renderer] ${details.message} (${details.sourceId}:${details.lineNumber})`,
    );
  });

  // External links: https and mailto only, and only the sites the app
  // links to without a question (see external-links.ts).
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void openExternalLink(mainWindow, url);
    return { action: "deny" };
  });

  const rendererUrl = !app.isPackaged
    ? process.env["ELECTRON_RENDERER_URL"]
    : undefined;
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (isRendererUrl(url, rendererUrl)) return;
    // The window stays on the app's page. Nothing is opened either: the
    // app's links ask for a new window (handled above), so a navigation
    // elsewhere is not one of them.
    event.preventDefault();
  });

  if (!app.isPackaged && process.env["ELECTRON_RENDERER_URL"]) {
    mainWindow.loadURL(process.env["ELECTRON_RENDERER_URL"]);
  } else {
    mainWindow.loadURL(APP_ENTRY_URL);
  }

  return mainWindow;
}

/**
 * Menu of release builds: Electron's default menu offers "Toggle Developer
 * Tools" and "Force Reload". This one keeps what the window needs, the
 * macOS app menu, editing (copy and paste in text fields on macOS) and
 * zoom, and nothing that opens the page's internals.
 */
function releaseMenu(): Menu {
  const view: Electron.MenuItemConstructorOptions = {
    label: "View",
    submenu: [
      { role: "resetZoom" },
      { role: "zoomIn" },
      { role: "zoomOut" },
      { type: "separator" },
      { role: "togglefullscreen" },
    ],
  };
  return Menu.buildFromTemplate(
    process.platform === "darwin"
      ? [
          { role: "appMenu" },
          { role: "editMenu" },
          view,
          { role: "windowMenu" },
        ]
      : [{ role: "editMenu" }, view],
  );
}

/** Hosts reported once each when a window request to them is blocked. */
const blockedHosts = new Set<string>();
let extraHostsCache: { at: number; hosts: string[] } | null = null;

/** The dev server's host in unpackaged runs (plain http), otherwise null. */
function devServerHost(): string | null {
  const dev = !app.isPackaged
    ? process.env["ELECTRON_RENDERER_URL"]
    : undefined;
  if (!dev) return null;
  try {
    return new URL(dev).hostname.toLowerCase();
  } catch {
    // Not a URL: no dev server.
    return null;
  }
}

/** The custom tile server and the policy's hosts. */
function extraWindowHosts(): string[] {
  const now = Date.now();
  if (extraHostsCache && now - extraHostsCache.at < 2_000)
    return extraHostsCache.hosts;
  // Hosts the administrator allowed in the machine-wide policy.
  const hosts: string[] = [...policyWindowHosts()];
  try {
    hosts.push(...ownImageHosts(getSettings()));
  } catch {
    // Unreadable settings: the fixed hosts only.
  }
  extraHostsCache = { at: now, hosts };
  return hosts;
}

/**
 * The window may fetch from its own origin only (CSP `connect-src`), but
 * images from any https host, since the user can add an own tile server.
 * Here every http(s) request a window makes is held against the hosts the
 * app actually draws tiles from, so injected markup could not send data
 * out as an image URL. Requests of the main and utility processes carry
 * no web contents and pass untouched.
 */
function restrictWindowRequests(): void {
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] },
    (details, callback) => {
      if (details.webContentsId == null) return callback({});
      if (
        isAllowedRendererImageUrl(
          details.url,
          extraWindowHosts(),
          devServerHost(),
        )
      )
        return callback({});
      let host = details.url;
      try {
        host = new URL(details.url).host;
      } catch {
        // Keep the raw URL for the log line.
      }
      if (!blockedHosts.has(host)) {
        blockedHosts.add(host);
        console.warn(`Blocked a window request to an unlisted host: ${host}`);
      }
      callback({ cancel: true });
    },
  );
}

/**
 * Authentication challenges. Integrated authentication (NTLM, Kerberos,
 * Negotiate) is answered by Chromium itself with the signed-in user's
 * credentials, for proxies and for the servers in the policy's
 * `proxy.authServerAllowlist`; it never reaches this handler. A proxy that
 * asks for a user name and password (Basic, Digest) gets a prompt in the
 * app window (services/core/proxy-auth.service.ts): answered once, refused on
 * cancel, after two minutes, without an app window, or when the policy's
 * `proxy.prompt` is false. The password is never stored or logged
 * (docs/admin-guide.md, "Network, proxy and TLS inspection").
 *
 * The challenges come from two places: `app.on("login")` below (utility
 * processes forked with `respondToAuthRequestsFromMainProcess`, and window
 * requests that may ask), and the main process's own sign-in handshake
 * (services/core/proxy-signin.service.ts), since its `net.fetch` never raises
 * `login`. Every other challenge keeps Electron's default (refused).
 *
 * A window in the background still asks: a job in the background must be
 * able to sign in. The window is not focused by force (keystrokes meant
 * for another app must not land in a password field); it is shown if it
 * was hidden and flashes (taskbar) or bounces (Dock) until the user turns
 * to it. A hidden test run (GLO_E2E_HIDDEN) gets the prompt without being
 * shown, so a test can answer it.
 */
function handleProxyLogins(): void {
  const prompter = configureProxyAuth({
    promptAllowed: proxyPromptAllowed,
    promptTarget: () => {
      const window = mainWindow;
      // Only the app window has the prompt (and passes the IPC sender check).
      if (!window || window.isDestroyed()) return null;
      const contents = window.webContents;
      return {
        isDestroyed: () => window.isDestroyed() || contents.isDestroyed(),
        send: (push) => {
          const checked = ProxyAuthPushSchema.safeParse(push);
          if (!checked.success) return;
          contents.send(IPC_PUSH.proxyAuthRequest, checked.data);
          if (checked.data.type === "open") drawAttentionTo(window);
        },
      };
    },
    log: (message, level) =>
      level === "warn" ? console.warn(message) : console.info(message),
  });
  app.on("login", (event, _webContents, details, authInfo, callback) => {
    if (!authInfo.isProxy) return;
    event.preventDefault();
    // webContents is null for a utility process; the prompt goes to the
    // app window either way.
    prompter.handle(
      {
        host: authInfo.host,
        port: authInfo.port,
        realm: authInfo.realm ?? "",
        scheme: authInfo.scheme,
      },
      callback,
      { firstAttempt: details.firstAuthAttempt },
    );
  });
  // Remembered answers live in memory until quit; open prompts are refused.
  app.on("will-quit", () => prompter.clear());
}

/** Makes a window in the background noticeable without taking the focus. */
function drawAttentionTo(window: BrowserWindow): void {
  if (window.isDestroyed() || window.isFocused() || e2eHidden) return;
  if (!window.isVisible()) window.showInactive();
  // Taskbar flash on Windows and Linux, a Dock bounce on macOS.
  window.flashFrame(true);
  window.once("focus", () => {
    if (!window.isDestroyed()) window.flashFrame(false);
  });
}

/**
 * The window's map tiles are cross-origin images: Chromium never asks for
 * proxy credentials for them, but reuses those the main process signed in
 * with. So the main process signs in to the proxy of the basemap hosts
 * once the window has loaded (it shows the prompt), and again when a
 * window request fails at the proxy. Tiles that failed before the sign-in
 * load on the next pan or zoom.
 */
function signInForWindowImages(window: BrowserWindow): void {
  const scheduler = new ProxySignInScheduler({
    resolveProxy: (url) => session.defaultSession.resolveProxy(url),
    // A GET whose body is dropped at once: a `net.fetch` HEAD that gets a
    // proxy's 407 hangs the main process (Electron 45).
    probe: async (url) => {
      const response = await fetchWithResilience(url, {}, { retries: 0 });
      await response.body?.cancel().catch(() => undefined);
    },
    // Only failures are logged: the map stays grey until the next sign-in.
    log: (message) => console.warn(message),
  });
  session.defaultSession.webRequest.onErrorOccurred(
    { urls: ["https://*/*"] },
    (details) => {
      if (details.webContentsId == null) return;
      if (!/ERR_TUNNEL_CONNECTION_FAILED|ERR_PROXY_AUTH/.test(details.error))
        return;
      void scheduler.ensure(details.url);
    },
  );
  window.webContents.once("did-finish-load", () => {
    setTimeout(() => {
      const hosts: string[] = [
        ...BASEMAP_IMAGE_HOSTS,
        ...BASEMAP_IMAGE_HOST_SUFFIXES,
      ];
      try {
        hosts.unshift(...ownImageHosts(getSettings()));
      } catch {
        // Unreadable settings: the fixed hosts only.
      }
      // One sign-in per proxy: hosts behind the same proxy wait for it.
      void (async () => {
        for (const host of hosts) await scheduler.ensure(`https://${host}/`);
      })();
    }, PROXY_SIGNIN_DELAY_MS);
  });
}

let mainWindow: BrowserWindow | null = null;

/** The app window in front, opened again if it was closed (macOS). */
function showWindow(): BrowserWindow {
  if (!mainWindow || mainWindow.isDestroyed())
    return (mainWindow = createWindow());
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!e2eHidden) mainWindow.focus();
  return mainWindow;
}

/** Imports the waiting watchlist files and tells the window about each. */
async function openWaitingFiles(): Promise<void> {
  const paths = filesToOpen.splice(0);
  if (paths.length === 0) return;
  const { webContents } = showWindow();
  if (webContents.isLoadingMainFrame())
    await new Promise<void>((resolve) =>
      webContents.once("did-finish-load", () => resolve()),
    );
  for (const path of paths) {
    const answer = await openWatchlistPath(path).then(
      (watchlist) => ({ watchlist, error: null }),
      (error: unknown) => ({
        watchlist: null,
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    push(IPC_PUSH.watchlistOpened, WatchlistOpenedSchema, {
      fileName: basename(path),
      ...answer,
    });
  }
}

const STARTUP_CHECK_DELAY_MS = 15_000;
/** After the window has loaded, so its prompt is listening. */
const PROXY_SIGNIN_DELAY_MS = 1_000;
/** After the window is up, so loading the model does not slow the first paint. */
const DETECTOR_WARM_UP_DELAY_MS = 1_500;

app.whenReady().then(() => {
  serveRenderer(join(__dirname, "../renderer"));
  // Chromium's network stack: system proxy and OS certificate store. A
  // proxy that asks for a password gets a sign-in handshake, since
  // `net.fetch` itself never raises `login` (services/core/proxy-signin.service.ts).
  const openSignInRequest = electronSignInRequest((options) =>
    net.request(options),
  );
  setHttpTransport(
    withProxySignIn(
      electronNetTransport((input, init) => net.fetch(input, init)),
      (url, signal, hooks) =>
        signInToProxy(
          url,
          { open: openSignInRequest, prompter: currentProxyAuth },
          signal,
          hooks,
        ),
    ),
  );
  // Public services ask clients to identify themselves (Nominatim policy).
  setUserAgent(
    `GroceryLotOccupancy/${app.getVersion()} (+https://github.com/JanisKre/Grocery-lot-occupancy)`,
  );

  // The app needs no permission of the web platform (camera, location,
  // notifications, USB, …): requests, checks and device access are refused.
  session.defaultSession.setPermissionRequestHandler(
    (_webContents, _permission, callback) => {
      callback(false);
    },
  );
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.setDevicePermissionHandler(() => false);
  restrictWindowRequests();
  handleProxyLogins();

  if (app.isPackaged) Menu.setApplicationMenu(releaseMenu());

  if (process.platform === "win32") {
    app.setAppUserModelId("io.github.janiskre.grocery-lot-occupancy");
  }
  if (process.platform === "darwin" && !app.isPackaged) {
    // A hidden test run gets no Dock icon and never becomes the active app.
    if (e2eHidden) app.setActivationPolicy("accessory");
    else app.dock?.setIcon(appIcon);
  }

  // No page may embed a <webview> (a frame with its own preferences).
  app.on("web-contents-created", (_, contents) => {
    contents.on("will-attach-webview", (event) => event.preventDefault());
  });

  app.on("browser-window-created", (_, window) => {
    if (!app.isPackaged) {
      window.webContents.on("before-input-event", (_, input) => {
        if (input.key === "F12") window.webContents.toggleDevTools();
        if (input.key === "F5") window.webContents.reload();
      });
    }
  });

  try {
    getDb();
  } catch (error) {
    // Without a database there is no window to show an error in: say what
    // happened instead of quitting silently (newer schema after a
    // downgrade, failed migration backup, full disk, locked file).
    console.error("Opening the local database failed:", error);
    if (cliCommand) {
      process.stderr.write("The local database could not be opened.\n");
      app.exit(1);
      return;
    }
    dialog.showErrorBox(
      "Local database could not be opened",
      `Grocery Lot Occupancy cannot start because its database could not be opened.\n\n${error instanceof Error ? error.message : String(error)}\n\nData folder: ${userDataDir}\nLog: ${join(userDataDir, "logs", "main.log")}`,
    );
    app.exit(1);
    return;
  }
  // Databases, backups and logs: readable by this user only.
  restrictDataFiles(userDataDir);
  // Requests beyond the built-in services go only to the addresses saved in
  // the settings and the policy (@shared/egress-hosts); read from the
  // database, hence installed once it is open.
  setConfiguredEgressHosts(() =>
    configuredEgressHosts(getSettings(), getPolicy(), policyWindowHosts()),
  );
  // AI record book: every provider request is written to the local database.
  configureAiLog(
    (entry) =>
      insertAiLogEntry(
        entry,
        effectiveAiLogRetention(getSettings().aiLogRetention),
      ),
    () => {
      try {
        return getSettings().aiLogEnabled !== false;
      } catch {
        return false;
      }
    },
  );
  try {
    configureCustomOverpass(getSettings().overpassUrl);
  } catch (error) {
    console.warn("Reading the Overpass setting failed:", error);
  }
  if (cliCommand) {
    // No window, no handlers for one: run the command and leave.
    app.dock?.hide();
    void runCli(cliCommand, {
      print: (line) => process.stdout.write(`${line}\n`),
      cwd: process.cwd(),
      listWatchlists,
      replicationFiles,
      zip: writeZip,
      report: buildReport,
      startJob: (start) => jobs.start(start),
      onJobEvent: (listener) => jobs.onEvent(listener),
      write: writeNew,
    }).then((code) => app.exit(code));
    return;
  }
  if (dataReset.failed.length > 0) {
    dialog.showErrorBox(
      "Local data not fully deleted",
      `These files could not be removed and will be retried on the next start:\n\n${dataReset.failed.join("\n")}`,
    );
  }
  mainWindow = createWindow();
  signInForWindowImages(mainWindow);
  registerIpcHandlers(() => mainWindow);
  app.on("second-instance", (_event, argv, workingDirectory) => {
    filesToOpen.push(...watchlistPaths(argv.slice(1), workingDirectory));
    showWindow();
    openFiles();
  });
  openFiles = () => void openWaitingFiles();
  openFiles();
  // GitHub release check (packaged builds, unless switched off).
  startUpdateChecks((status) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      push(IPC_PUSH.updateChanged, UpdateStatusSchema, status);
    }
  });
  // Housekeeping: expired imagery tiles only take up room in the database.
  setTimeout(() => pruneExpiredTiles(), STARTUP_CHECK_DELAY_MS * 2);
  // Geocoding answers hold addresses: kept no longer than the retention.
  setTimeout(() => {
    try {
      const removed = pruneGeocodingCache();
      if (removed > 0)
        console.info(`Geocoding cache: ${removed} old answers removed.`);
    } catch (error) {
      console.warn("Pruning the geocoding cache failed:", error);
    }
  }, STARTUP_CHECK_DELAY_MS);
  // Load the vehicle model while the user is still looking at the map, so
  // the first scan does not wait for the inference processes to start.
  setTimeout(() => warmUpDetector(), DETECTOR_WARM_UP_DELAY_MS);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) showWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

// After every window has closed, not before.
app.on("will-quit", () => {
  closeDb();
  closeCacheDb();
});
