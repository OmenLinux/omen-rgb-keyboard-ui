const { app, BrowserWindow, ipcMain, nativeTheme, clipboard, shell, dialog } = require("electron");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, spawnSync, execFile } = require("child_process");
const driver = require("./driver");
const optimus = require("./optimus");
const gpuWindows = require("./gpuWindows");
const installWindows = require("./installWindows");
const metricsWindows = require("./metricsWindows");
const { setupAutoUpdater } = require("./updater");
const { getMachineModelLabel } = require("./machineModel");
const { getSystemMetrics } = require("./systemMetrics");

function copyInstallScriptToTmp(filename) {
  const bundled = path.join(__dirname, "scripts", filename);
  const dest =
    filename === "install-helper.sh"
      ? path.join(os.tmpdir(), "omen-ui-install-helper.sh")
      : path.join(os.tmpdir(), "omen-ui-install-automation.sh");
  fs.copyFileSync(bundled, dest);
  try {
    fs.chmodSync(dest, 0o755);
  } catch {}
  return dest;
}

function launchInstallHelperTerminal() {
  if (process.platform !== "linux") {
    return { ok: false, error: "Installer helper is only for Linux." };
  }
  let scriptPath;
  try {
    scriptPath = copyInstallScriptToTmp("install-helper.sh");
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    return { ok: false, error: msg };
  }
  const sh = `exec bash ${JSON.stringify(scriptPath)}`;

  const attempts = [
    ["gnome-terminal", ["--wait", "--", "bash", "-lc", sh]],
    ["konsole", ["-e", "bash", "-lc", sh]],
    ["xfce4-terminal", ["-e", "bash", "-lc", sh]],
    ["x-terminal-emulator", ["-e", "bash", "-lc", sh]],
    ["xterm", ["-e", "bash", "-lc", sh]],
  ];

  for (const [bin, args] of attempts) {
    const child = spawn(bin, args, { detached: true, stdio: "ignore" });
    if (child.error) continue;
    child.unref();
    return { ok: true, terminal: bin };
  }
  return { ok: false, error: "No supported terminal emulator found in PATH." };
}

const isDev = process.env.NODE_ENV === "development";

let mainWindow;
let updaterApi = null;

function createWindow() {
  nativeTheme.themeSource = "dark";

  mainWindow = new BrowserWindow({
    title: "OmenLinux",
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: "#0c0c0c",
    icon: path.join(__dirname, "icon.png"),
    frame: false,
    titleBarStyle: "hidden",
    trafficLightPosition: { x: 12, y: 12 },
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
    show: false,
  });

  if (isDev) {
    mainWindow.loadURL("http://127.0.0.1:5173/");
  } else {
    mainWindow.loadFile(path.join(__dirname, "..", "dist", "renderer", "index.html"));
  }

  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

ipcMain.on("window-minimize", () => {
  mainWindow?.minimize();
});

ipcMain.on("window-maximize", () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow.maximize();
  }
});

ipcMain.on("window-close", () => {
  mainWindow?.close();
});

ipcMain.handle("window-is-maximized", () => {
  return mainWindow?.isMaximized() ?? false;
});

ipcMain.handle("shell-get-machine-model", () => {
  try {
    return getMachineModelLabel();
  } catch {
    try {
      const h = os.hostname().trim();
      if (h && h !== "localhost") return h;
    } catch {}
    return "This PC";
  }
});

ipcMain.handle("driver-get-status", () => driver.getDriverStatus());

/** PID to name for recently listed processes. */
const listedProcesses = new Map();

ipcMain.handle("system-get-metrics", async () => {
  const metrics = getSystemMetrics();
  if (process.platform !== "win32") return metrics;
  // Windows has no hwmon: temperature and fan speed come from the driver service.
  const number = async (name) => {
    const r = await driver.trySysfsRead(name);
    const n = r.ok ? Number.parseInt(r.value, 10) : NaN;
    return Number.isFinite(n) ? n : null;
  };
  const live = await metricsWindows.sample();
  for (const p of live?.processes ?? []) {
    listedProcesses.delete(p.pid);
    listedProcesses.set(p.pid, p.name);
  }
  while (listedProcesses.size > 64) listedProcesses.delete(listedProcesses.keys().next().value);
  const mbps = (bytes) => Math.round((bytes * 8) / 1e5) / 10;
  const activity = live
    ? {
        cpuUtilPct: Math.round(live.cpu),
        netDownMbps: mbps(live.netDown),
        netUpMbps: mbps(live.netUp),
        topProcesses: live.processes.map((p) => ({
          pid: p.pid,
          name: p.name,
          cpuPct: p.cpu,
          gpuPct: p.gpu,
          ramMb: p.ramMb,
        })),
      }
    : {};
  const cpuTempC = await number("fan/cpu_temp");
  const rpms = [await number("fan/cpu_fan_rpm"), await number("fan/gpu_fan_rpm")].filter((n) => n > 0);
  return {
    ...metrics,
    ...activity,
    cpuTempC: cpuTempC ?? metrics.cpuTempC,
    fanRpm: rpms.length ? Math.round(rpms.reduce((a, b) => a + b, 0) / rpms.length) : metrics.fanRpm,
  };
});

// The image name (without .exe) currently running under a PID, or null.
function imageName(pid) {
  const tasklist = path.join(process.env.SystemRoot || "C:\Windows", "System32", "tasklist.exe");
  return new Promise((resolve) => {
    execFile(tasklist, ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { windowsHide: true }, (error, stdout) => {
      const match = !error && /^"([^"]*)"/.exec(stdout);
      resolve(match ? match[1].replace(/\.exe$/i, "") : null);
    });
  });
}

ipcMain.handle("system-end-process", async (_e, pid) => {
  if (process.platform !== "win32" || !Number.isInteger(pid) || pid <= 4) return { ok: false, error: "Not allowed" };
  if (app.getAppMetrics().some((m) => m.pid === pid)) return { ok: false, error: "That is this app" };
  // Only processes this app has listed can be ended.
  const name = listedProcesses.get(pid);
  if (!name) return { ok: false, error: "That process is no longer listed" };

  const { response } = await dialog.showMessageBox(mainWindow, {
    type: "warning",
    buttons: ["Cancel", "End task"],
    defaultId: 0,
    cancelId: 0,
    message: `End ${name} (PID ${pid})?`,
    detail: "Unsaved work in that program will be lost.",
  });
  if (response !== 1) return { ok: false, cancelled: true };

  // It may have exited, and the PID been reused, while the dialog was open.
  const running = await imageName(pid);
  if (running?.toLowerCase() !== name.toLowerCase()) return { ok: false, error: "That process already exited" };
  try {
    process.kill(pid);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.code === "EPERM" ? "Windows denied access to that process" : e.message };
  }
});

ipcMain.handle("system-open-task-manager", async () => {
  if (process.platform !== "win32") return { ok: false };
  const taskmgr = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "Taskmgr.exe");
  return { ok: !(await shell.openPath(taskmgr)) };
});

ipcMain.handle("driver-copy-text", (_e, text) => {
  if (typeof text !== "string") return { ok: false };
  clipboard.writeText(text);
  return { ok: true };
});

ipcMain.handle("driver-open-external", async (_e, url) => {
  if (typeof url !== "string" || !/^https?:\/\//i.test(url)) return { ok: false };
  await shell.openExternal(url);
  return { ok: true };
});

ipcMain.handle("driver-sysfs-write", (_e, payload) => {
  if (!payload || typeof payload.name !== "string") return { ok: false, error: "Bad payload" };
  return driver.trySysfsWrite(payload.name, payload.value ?? "");
});

ipcMain.handle("driver-sysfs-read", (_e, name) => {
  if (typeof name !== "string") return { ok: false, error: "Bad name" };
  return driver.trySysfsRead(name);
});

ipcMain.handle("driver-launch-install-helper", () => launchInstallHelperTerminal());

ipcMain.handle("driver-install-one-click", () => {
  if (process.platform === "win32") return installWindows.install();
  if (process.platform !== "linux") {
    return { ok: false, error: "Linux only." };
  }
  let automationPath;
  try {
    automationPath = copyInstallScriptToTmp("install-automation.sh");
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    return { ok: false, error: msg };
  }

  const whichPk = spawnSync("which", ["pkexec"], { encoding: "utf8" });
  if (whichPk.status === 0 && whichPk.stdout.trim()) {
    const child = spawn("pkexec", ["bash", automationPath], {
      detached: true,
      stdio: "ignore",
      env: { ...process.env },
    });
    if (child.pid) {
      child.unref();
      return { ok: true, method: "pkexec" };
    }
  }

  const t = launchInstallHelperTerminal();
  if (t.ok) {
    return { ok: true, method: "terminal", terminal: t.terminal };
  }
  return {
    ok: false,
    error: t.error ?? "Could not start installer (no pkexec and no supported terminal).",
  };
});

ipcMain.handle("optimus-get-status", () =>
  process.platform === "win32" ? gpuWindows.getStatus() : optimus.getOptimusStatus(),
);

ipcMain.handle("optimus-switch", (_e, mode) => {
  if (typeof mode !== "string") return { ok: false, error: "Bad mode" };
  if (process.platform === "win32") return gpuWindows.switchMode(mode);
  return optimus.switchOptimusMode(mode, { noConfirm: true });
});

ipcMain.handle("optimus-install", () => optimus.installOptimusManager());

ipcMain.handle("optimus-enable-service", () => optimus.enableOptimusService());

ipcMain.handle("optimus-fix-setup", () => optimus.fixOptimusSetup());

ipcMain.handle("optimus-fix-gdm-prime", () => optimus.fixGdmPrime());

ipcMain.handle("optimus-repair-state", () => optimus.repairOptimusState());

ipcMain.handle("app-get-version", () => app.getVersion());

ipcMain.handle("updater-check", async () => {
  if (!updaterApi) return { ok: false, reason: "unavailable" };
  return updaterApi.check();
});

ipcMain.handle("updater-install", () => {
  if (!updaterApi) return { ok: false, reason: "unavailable" };
  return updaterApi.install();
});

app.whenReady().then(() => {
  createWindow();
  updaterApi = setupAutoUpdater({
    isDev,
    send: (payload) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("updater-event", payload);
      }
    },
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
