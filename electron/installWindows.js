// One-click install of the OmenWinDrv service: the latest GitHub release, or the
// copy that came with the app when that cannot be fetched. Either way the
// installer runs through the normal Windows elevation prompt.
const { app, net } = require("electron");
const childProcess = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const REPO = "OmenLinux/OmenWinDrv";
const CANCELLED = 1223; // Windows ERROR_CANCELLED: the prompt was declined
const MAX_BYTES = 20 * 1024 * 1024;

// Paths arrive in environment variables, so nothing in them is parsed as
// PowerShell.
const ELEVATE = `
try {
  $arguments = '-NoProfile -ExecutionPolicy Bypass -File "{0}"' -f $env:OMEN_INSTALLER
  if ($env:OMEN_ZIP) { $arguments += ' -Zip "{0}" -Sha256 {1}' -f $env:OMEN_ZIP, $env:OMEN_SHA256 }
  else { $arguments += ' -PauseOnError' }
  $p = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -ArgumentList $arguments
  exit $p.ExitCode
} catch {
  exit ${CANCELLED}
}`;

let running = null;

async function get(url) {
  const response = await net.fetch(url, {
    headers: { "User-Agent": "omen-ui", Accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const body = Buffer.from(await response.arrayBuffer());
  if (body.length > MAX_BYTES) throw new Error("The download is unexpectedly large");
  return body;
}

/** The newest release's zip and the checksum GitHub lists for it. */
async function latestRelease() {
  const release = JSON.parse(await get(`https://api.github.com/repos/${REPO}/releases/latest`));
  const asset = release.assets?.find((a) => /^OmenWinDrv-.*\.zip$/.test(a.name));
  const prefix = `https://github.com/${REPO}/releases/download/`;
  if (!asset?.browser_download_url.startsWith(prefix)) throw new Error("The release has no driver zip");

  let sha256 = /^sha256:([0-9a-f]{64})$/i.exec(asset.digest ?? "")?.[1];
  if (!sha256) {
    const list = release.assets.find((a) => a.name === `${asset.name}.sha256`);
    if (list?.browser_download_url.startsWith(prefix)) {
      sha256 = /^[0-9a-f]{64}/i.exec(String(await get(list.browser_download_url)))?.[0];
    }
  }
  if (!sha256) throw new Error("The release has no checksum");
  return { version: release.tag_name, url: asset.browser_download_url, sha256: sha256.toLowerCase() };
}

/** The folder holding the driver that came with the app, or null. */
function localDir() {
  // From source: a driver checkout next to this one.
  const dir = app.isPackaged
    ? path.join(process.resourcesPath, "driver")
    : path.resolve(__dirname, "..", "..", "OmenWinDrv");
  const programs = app.isPackaged ? dir : path.join(dir, "build");
  const needed = [path.join(dir, "install.ps1"), path.join(programs, "omenrgb.exe")];
  return needed.every((file) => fs.existsSync(file)) ? dir : null;
}

function elevate(env) {
  const powershell = path.join(
    process.env.SystemRoot || "C:\\Windows",
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  return new Promise((resolve) => {
    const child = childProcess.spawn(powershell, ["-NoProfile", "-NonInteractive", "-Command", ELEVATE], {
      env: { ...process.env, OMEN_ZIP: "", OMEN_SHA256: "", ...env },
      stdio: "ignore",
      windowsHide: true,
    });
    child.on("error", (e) => resolve({ ok: false, error: e.message }));
    child.on("exit", (code) => {
      if (code === 0) resolve({ ok: true, method: "uac" });
      else if (code === CANCELLED) resolve({ ok: false, error: "Installation was not approved." });
      else resolve({ ok: false, error: "The installer failed. Its window showed the reason." });
    });
  });
}

async function run() {
  let release;
  let zip;
  try {
    release = await latestRelease();
    zip = await get(release.url);
  } catch (e) {
    const dir = localDir();
    if (!dir) return { ok: false, error: `Could not download the driver: ${e.message}.` };
    const result = await elevate({ OMEN_INSTALLER: path.join(dir, "install.ps1") });
    if (result.ok) result.message = `Installed the driver that came with the app (${e.message}).`;
    return result;
  }

  // A mismatch is never a reason to install something else instead.
  if (crypto.createHash("sha256").update(zip).digest("hex") !== release.sha256) {
    return { ok: false, error: "The download does not match its checksum. Nothing was installed." };
  }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "omen-driver-"));
  try {
    const file = path.join(work, "driver.zip");
    fs.writeFileSync(file, zip);
    const script = path.join(__dirname, "scripts", "install-release.ps1").replace("app.asar", "app.asar.unpacked");
    const result = await elevate({ OMEN_INSTALLER: script, OMEN_ZIP: file, OMEN_SHA256: release.sha256 });
    if (result.ok) result.message = `Installed driver ${release.version}.`;
    return result;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

function install() {
  running ??= run()
    .catch((e) => ({ ok: false, error: e.message }))
    .finally(() => (running = null));
  return running;
}

module.exports = { install };
