// Windows desktop shell: starts the local server and database, then opens the app in its own window.
const { app, BrowserWindow, Menu, dialog, shell } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const PORT = 47821; // fixed so saved browser data (drafts, cache, session) always stays with the app
const APP_NAME = "المتألق الأولى";

let appServer = null;
let quitting = false;

if (!app.requestSingleInstanceLock()) {
  app.exit(0);
}

app.on("second-instance", () => {
  const [win] = BrowserWindow.getAllWindows();
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

function buildMenu() {
  const template = [
    {
      label: "عرض",
      submenu: [
        { role: "reload", label: "تحديث" },
        { role: "forceReload", label: "تحديث كامل" },
        { type: "separator" },
        { role: "resetZoom", label: "الحجم الطبيعي" },
        { role: "zoomIn", label: "تكبير" },
        { role: "zoomOut", label: "تصغير" },
        { type: "separator" },
        { role: "togglefullscreen", label: "ملء الشاشة" },
      ],
    },
    {
      label: "البيانات",
      submenu: [
        {
          label: "أخذ نسخة احتياطية الآن",
          click: async () => {
            const file = await appServer?.backend.backupNow("manual");
            dialog.showMessageBox({ type: file ? "info" : "error", message: file ? "تم حفظ نسخة احتياطية من البيانات." : "تعذر حفظ النسخة الاحتياطية.", detail: file ?? "" });
          },
        },
        { label: "فتح مجلد النسخ الاحتياطية", click: () => appServer && shell.openPath(appServer.backend.backupsDir) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    title: APP_NAME,
    autoHideMenuBar: true,
    backgroundColor: "#ffffff",
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  win.once("ready-to-show", () => {
    win.maximize();
    win.show();
  });
  win.loadURL(appServer.url);
  return win;
}

app.on("web-contents-created", (_event, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    const own = `http://127.0.0.1:${PORT}/`;
    if (url === "about:blank" || url === "" || url.startsWith(own) || url.startsWith(`blob:${own}`)) {
      return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true, title: APP_NAME } };
    }
    if (/^(https?:|mailto:|tel:|whatsapp:)/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  contents.on("will-navigate", (event, url) => {
    if (!url.startsWith(`http://127.0.0.1:${PORT}/`)) {
      event.preventDefault();
      if (/^https?:/.test(url)) shell.openExternal(url);
    }
  });
});

app.on("window-all-closed", () => app.quit());

app.on("before-quit", (event) => {
  if (quitting || !appServer) return;
  event.preventDefault();
  quitting = true;
  // Save a final backup and close the database cleanly before exiting.
  appServer
    .close()
    .catch((error) => console.error(error))
    .finally(() => app.exit(0));
});

app.whenReady().then(async () => {
  buildMenu();
  try {
    const { startAppServer } = await import(pathToFileURL(path.join(__dirname, "app-server.mjs")).href);
    appServer = await startAppServer({
      appDir: __dirname,
      dataDir: path.join(app.getPath("userData"), "data"),
      port: PORT,
    });
  } catch (error) {
    const busy = error && error.code === "EADDRINUSE";
    dialog.showErrorBox(
      APP_NAME,
      busy
        ? "البرنامج يعمل مسبقاً أو أن المنفذ مستعمل من برنامج آخر. أغلق النسخة الأخرى ثم أعد المحاولة."
        : `تعذر تشغيل قاعدة البيانات المحلية.\n\n${error && error.message ? error.message : error}`,
    );
    app.exit(1);
    return;
  }
  createWindow();
});
